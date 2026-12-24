#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
שרת בול פגיעה (Mastermind) למשחק בין שני מחשבים באותה רשת.

השרת עושה שלושה דברים:
  1. מגיש את index.html ו-js.js (כך שהמחשב השני לא צריך להעתיק שום קובץ,
     מספיק לפתוח בדפדפן את הכתובת שהשרת מדפיס).
  2. מנהל משתמשים: הרשמה, התחברות, ואישור משתמשים חדשים על ידי מנהל.
  3. מנהל חדרי משחק דרך WebSocket בכתובת /ws.

עקרונות:
  * הרשמה: כל אחד יכול לבקש חשבון, אבל החשבון לא פעיל עד שהמנהל מאשר אותו.
    שם משתמש הוא ייחודי (בלי הבדל בין אותיות גדולות לקטנות).
  * סיסמאות לא נשמרות כטקסט. נשמר רק hash (PBKDF2 עם salt אקראי לכל משתמש)
    בקובץ users.json שליד השרת.
  * חשבון מנהל נוצר בטרמינל בהרצה הראשונה (או עם --create-admin).
    המנהל מאשר ודוחה משתמשים מתוך המשחק עצמו, באזור "ניהול משתמשים".
  * השרת הוא "מקור האמת" במשחק. הוא שומר את הקוד הסודי, מחשב את הפידבק
    ומחליט מי ניצח. הקוד הסודי לא נשלח למנחש עד שהמשחק נגמר.
  * בכל שינוי השרת שולח לכל שחקן "תמונת מצב" מלאה (state), והדפדפן מצייר אותה.
  * הודעת "preview" מעבירה ליריב, בזמן אמת, את המשבצות שהמנחש צובע כרגע.

הרצה:   python server.py            (פורט ברירת מחדל 8765)
         python server.py --port 9000
         python server.py --create-admin   (יצירת מנהל חדש או איפוס סיסמת מנהל)

הערה על אבטחה: החיבור הוא ws:// ללא הצפנה, כלומר הסיסמה עוברת ברשת המקומית
כטקסט גלוי. זה סביר לרשת ביתית, אבל אל תשתמשו בסיסמה שאתם משתמשים בה בשירותים אחרים.

שמירת משתמשים - שני מצבים:
  * מקומי (ברירת מחדל): טבלת users בקובץ mastermind.db (SQLite).
  * ענן: אם מוגדר משתנה הסביבה DATABASE_URL (כתובת חיבור ל-Postgres), המשתמשים
    נשמרים שם במקום בקובץ. זה הכרחי כשמעלים את השרת לאחסון כמו Render, כי שם
    הדיסק המקומי נמחק בכל הפעלה מחדש - קובץ היה "נעלם" מדי פעם.
    בלי טרמינל אינטראקטיבי (כמו באחסון ענן), יוצרים את חשבון המנהל הראשון
    ממשתני הסביבה ADMIN_USERNAME ו-ADMIN_PASSWORD, אם הם מוגדרים.
"""

import argparse
import asyncio
import getpass
import hashlib
import hmac
import json
import os
import random
import re
import secrets
import socket
import sqlite3
import sys
import time
from contextlib import closing

from aiohttp import WSMsgType, web

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
USERS_FILE = os.path.join(BASE_DIR, "users.json")     # הקובץ הישן (להעברה)
DB_FILE = os.path.join(BASE_DIR, "mastermind.db")     # מסד נתונים מקומי (SQLite)

# אם מוגדר, המשתמשים נשמרים ב-Postgres (לאחסון בענן) במקום בקובץ המקומי.
# ראו init_db / load_users / save_users.
DATABASE_URL = os.environ.get("DATABASE_URL")
db_pool = None

# גבולות זהים לאלה שבצד הלקוח (השרת לא סומך על הלקוח ובודק שוב)
MIN_COLORS, MAX_COLORS = 2, 8
MIN_LEN, MAX_LEN = 2, 8
MIN_GUESSES, MAX_GUESSES = 1, 20

# כללי חשבונות
USERNAME_RE = re.compile(r"^[\w.\-]{3,20}$")   # אותיות (גם בעברית), ספרות, _ . -
MIN_PASSWORD, MAX_PASSWORD = 6, 128
MAX_PENDING = 50                # מגבלה על בקשות ממתינות, נגד הצפה
PBKDF2_ROUNDS = 200_000
DUMMY_SALT = "00" * 16          # לחישוב hash "לחינם" כשהמשתמש לא קיים (מונע הבדלי זמן)

# הגנה מניחוש סיסמאות: אחרי כמה כישלונות מאותה כתובת חוסמים זמנית
MAX_FAILS, FAIL_WINDOW = 8, 300  # 8 כישלונות ב-5 דקות


# ---------------------------------------------------------------------------
# משתמשים: שמירה בקובץ, hash של סיסמאות
# ---------------------------------------------------------------------------
users = {}            # מפתח (שם משתמש באותיות קטנות) -> רשומת משתמש
online_users = {}     # מפתח -> ה-WebSocket המחובר של המשתמש (חיבור אחד לכל משתמש)
admin_sockets = set() # חיבורים של מנהלים מחוברים (לעדכון חי של רשימת הממתינים)
failed_logins = {}    # כתובת IP -> רשימת זמנים של כישלונות


# ---- SQL: כל משתמש הוא שורה בטבלה users ----
CREATE_SQL = """
    CREATE TABLE IF NOT EXISTS users (
        user_key TEXT PRIMARY KEY,   -- שם המשתמש באותיות קטנות, ייחודי
        username TEXT NOT NULL,
        salt     TEXT NOT NULL,
        hash     TEXT NOT NULL,      -- hash של הסיסמה, לא הסיסמה עצמה
        approved BOOLEAN NOT NULL,
        is_admin BOOLEAN NOT NULL,
        created  BIGINT NOT NULL
    )
"""
SELECT_SQL = "SELECT * FROM users"
# הוספת משתמש, ואם הוא כבר קיים - עדכון השורה שלו
UPSERT_SQL = """
    INSERT INTO users (user_key, username, salt, hash, approved, is_admin, created)
    VALUES ($1, $2, $3, $4, $5, $6, $7)
    ON CONFLICT (user_key) DO UPDATE SET
        username = EXCLUDED.username, salt = EXCLUDED.salt, hash = EXCLUDED.hash,
        approved = EXCLUDED.approved, is_admin = EXCLUDED.is_admin,
        created = EXCLUDED.created
"""
DELETE_SQL = "DELETE FROM users WHERE user_key = $1"
FIELDS = ("username", "salt", "hash", "approved", "is_admin", "created")
save_lock = asyncio.Lock()   # שתי שמירות לא ירוצו במקביל


def open_sqlite():
    return sqlite3.connect(DB_FILE)


async def init_db():
    """יוצר את הטבלה: ב-Postgres אם DATABASE_URL מוגדר, אחרת בקובץ SQLite."""
    global db_pool
    if not DATABASE_URL:
        with closing(open_sqlite()) as db, db:
            db.execute(CREATE_SQL)
        return
    import asyncpg   # יבוא רק כשבאמת צריך, כדי שלא יהיה הכרחי במצב מקומי
    db_pool = await asyncpg.create_pool(DATABASE_URL, min_size=1, max_size=5)
    async with db_pool.acquire() as conn:
        await conn.execute(CREATE_SQL)


async def load_old_users():
    """המשתמשים מהשיטה הקודמת (JSON), להעברה חד-פעמית לטבלה."""
    if db_pool is not None:
        async with db_pool.acquire() as conn:
            if await conn.fetchval("SELECT to_regclass('app_data')") is None:
                return {}
            row = await conn.fetchrow("SELECT value FROM app_data WHERE key = 'users'")
        return json.loads(row["value"]) if row else {}
    if os.path.exists(USERS_FILE):
        with open(USERS_FILE, encoding="utf-8") as f:
            return json.load(f)
    return {}


async def load_users():
    global users
    if db_pool is not None:
        async with db_pool.acquire() as conn:
            rows = await conn.fetch(SELECT_SQL)
    else:
        with closing(open_sqlite()) as db:
            db.row_factory = sqlite3.Row
            rows = db.execute(SELECT_SQL).fetchall()
    users = {}
    for row in rows:
        u = {name: row[name] for name in FIELDS}
        u["approved"] = bool(u["approved"])   # SQLite שומר 0/1
        u["is_admin"] = bool(u["is_admin"])
        users[row["user_key"]] = u
    if not users:                             # טבלה ריקה: מעבירים משתמשים ישנים
        users = await load_old_users()
        if users:
            await save_users()


async def save_users():
    async with save_lock:
        rows = [(key, *(u[name] for name in FIELDS)) for key, u in users.items()]
        keys = {row[0] for row in rows}
        if db_pool is not None:
            async with db_pool.acquire() as conn:
                async with conn.transaction():
                    old = await conn.fetch("SELECT user_key FROM users")
                    gone = [(r["user_key"],) for r in old if r["user_key"] not in keys]
                    await conn.executemany(DELETE_SQL, gone)
                    await conn.executemany(UPSERT_SQL, rows)
            return
        with closing(open_sqlite()) as db, db:   # db: שומר (commit) בסוף
            old = db.execute("SELECT user_key FROM users").fetchall()
            gone = [(k,) for (k,) in old if k not in keys]
            db.executemany(DELETE_SQL.replace("$", "?"), gone)
            db.executemany(UPSERT_SQL.replace("$", "?"), rows)


def hash_password(password, salt_hex):
    return hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), PBKDF2_ROUNDS
    ).hex()


def make_user(username, password, approved, is_admin):
    salt = secrets.token_hex(16)
    return {
        "username": username,
        "salt": salt,
        "hash": hash_password(password, salt),
        "approved": approved,
        "is_admin": is_admin,
        "created": int(time.time()),
    }


def user_key(username):
    return username.casefold()


def user_list():
    """הרשימה שהמנהל רואה. הממתינים ראשונים."""
    items = [
        {"username": u["username"], "approved": u["approved"], "is_admin": u["is_admin"]}
        for u in users.values()
    ]
    items.sort(key=lambda x: (x["approved"], x["username"].casefold()))
    return items


async def push_admin_list():
    payload = {"type": "admin_users", "users": user_list()}
    for ws in list(admin_sockets):
        if not ws.closed:
            try:
                await ws.send_json(payload)
            except ConnectionError:
                pass


async def create_admin_interactive():
    """יוצר (או מאפס סיסמה של) חשבון מנהל.
    בטרמינל אינטראקטיבי - שואל שם וסיסמה. באחסון בענן, בלי טרמינל כזה,
    יוצר את המנהל ממשתני הסביבה ADMIN_USERNAME ו-ADMIN_PASSWORD במקום."""
    if not sys.stdin.isatty():
        env_user = os.environ.get("ADMIN_USERNAME")
        env_pass = os.environ.get("ADMIN_PASSWORD")
        if (env_user and env_pass and USERNAME_RE.match(env_user)
                and MIN_PASSWORD <= len(env_pass) <= MAX_PASSWORD):
            key = user_key(env_user)
            users[key] = make_user(env_user, env_pass, approved=True, is_admin=True)
            await save_users()
            print(f"חשבון המנהל '{env_user}' נוצר ממשתני הסביבה.")
            return
        print("אין חשבון מנהל, והשרת לא רץ בטרמינל אינטראקטיבי.")
        print("הגדירו משתני סביבה ADMIN_USERNAME ו-ADMIN_PASSWORD, או הריצו פעם אחת:")
        print("  python server.py --create-admin")
        sys.exit(1)

    print("=" * 56)
    print(" יצירת חשבון מנהל")
    print("=" * 56)
    while True:
        username = input("שם משתמש למנהל: ").strip()
        if USERNAME_RE.match(username):
            break
        print("שם משתמש חייב להיות 3-20 תווים: אותיות, ספרות, _ . -")
    while True:
        p1 = getpass.getpass("סיסמה (לא תוצג על המסך): ")
        if not (MIN_PASSWORD <= len(p1) <= MAX_PASSWORD):
            print(f"הסיסמה חייבת להיות באורך {MIN_PASSWORD}-{MAX_PASSWORD} תווים.")
            continue
        if p1 != getpass.getpass("הקלד שוב: "):
            print("הסיסמאות לא זהות.")
            continue
        break

    key = user_key(username)
    if key in users and not users[key]["is_admin"]:
        print("שם המשתמש הזה כבר קיים כמשתמש רגיל. בחרו שם אחר.")
        return await create_admin_interactive()
    users[key] = make_user(username, p1, approved=True, is_admin=True)
    await save_users()
    print(f"חשבון המנהל '{username}' נשמר.\n")


async def run_hash(password, salt_hex):
    """PBKDF2 לוקח כמה עשרות מילישניות. מריצים ב-thread כדי לא לתקוע את השרת."""
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(None, hash_password, password, salt_hex)


def recent_failures(ip):
    now = time.time()
    fails = [t for t in failed_logins.get(ip, []) if now - t < FAIL_WINDOW]
    failed_logins[ip] = fails
    return len(fails)


async def do_register(username, password):
    """מחזיר (הצלחה, הודעה)."""
    if not USERNAME_RE.match(username):
        return False, "שם משתמש חייב להיות 3-20 תווים: אותיות, ספרות, _ . -"
    if not (MIN_PASSWORD <= len(password) <= MAX_PASSWORD):
        return False, f"הסיסמה חייבת להיות באורך {MIN_PASSWORD}-{MAX_PASSWORD} תווים."
    if user_key(username) in users:
        return False, "שם המשתמש הזה כבר תפוס."
    if sum(1 for u in users.values() if not u["approved"]) >= MAX_PENDING:
        return False, "יש כרגע יותר מדי בקשות ממתינות. נסו מאוחר יותר."

    salt = secrets.token_hex(16)
    h = await run_hash(password, salt)
    key = user_key(username)
    if key in users:   # מישהו אחר נרשם עם אותו שם בזמן שחישבנו את ה-hash
        return False, "שם המשתמש הזה כבר תפוס."
    users[key] = {
        "username": username, "salt": salt, "hash": h,
        "approved": False, "is_admin": False, "created": int(time.time()),
    }
    await save_users()
    await push_admin_list()
    return True, "נרשמת בהצלחה! החשבון ימתין לאישור המנהל. אחרי שיאשרו אותו אפשר להתחבר."


async def do_login(username, password, ip):
    """מחזיר (הצלחה, הודעה, מפתח משתמש)."""
    if recent_failures(ip) >= MAX_FAILS:
        return False, "יותר מדי ניסיונות כושלים. נסו שוב בעוד כמה דקות.", None

    key = user_key(username)
    rec = users.get(key)
    h = await run_hash(password, rec["salt"] if rec else DUMMY_SALT)
    if rec is None or not hmac.compare_digest(h, rec["hash"]):
        failed_logins.setdefault(ip, []).append(time.time())
        return False, "שם משתמש או סיסמה שגויים.", None

    if not rec["approved"]:
        return False, "החשבון עדיין ממתין לאישור המנהל.", None

    existing = online_users.get(key)
    if existing is not None and not existing.closed:
        return False, "המשתמש הזה כבר מחובר ממקום אחר.", None

    failed_logins.pop(ip, None)
    return True, "", key


# ---------------------------------------------------------------------------
# לוגיקת המשחק: אותו אלגוריתם בדיוק כמו feedback() ב-js.js
# ---------------------------------------------------------------------------
def feedback(guess, code):
    """מחזיר (בולים, פגיעות). בול = צבע נכון במקום נכון, פגיעה = צבע נכון במקום שגוי."""
    g, c = list(guess), list(code)
    black = white = 0

    # מעבר 1: בולים
    for i in range(len(g)):
        if g[i] == c[i]:
            black += 1
            g[i] = c[i] = None

    # מעבר 2: פגיעות (כל צבע בקוד נספר פעם אחת בלבד)
    for i in range(len(g)):
        if g[i] is not None and g[i] in c:
            white += 1
            c[c.index(g[i])] = None

    return black, white


def is_int_list(value, length, num_colors, allow_none=False):
    """בדיקה שהערך הוא רשימה באורך הנכון של מספרים בטווח הצבעים."""
    if not isinstance(value, list) or len(value) != length:
        return False
    for x in value:
        if x is None and allow_none:
            continue
        if isinstance(x, bool) or not isinstance(x, int) or not (0 <= x < num_colors):
            return False
    return True


# ---------------------------------------------------------------------------
# מודל: שחקן וחדר
# ---------------------------------------------------------------------------
class Player:
    def __init__(self, name, ws):
        self.name = name         # שם המשתמש המאומת
        self.ws = ws
        self.connected = True
        self.wins = 0


class Room:
    def __init__(self, code, settings):
        self.code = code
        self.settings = settings
        self.players = []        # עד שני שחקנים. האינדקס 0 הוא מי שיצר את החדר
        self.maker = 0           # אינדקס השחקן שמגדיר את הקוד (השני מנחש)
        self.phase = "waiting"   # waiting -> setting_code -> guessing -> (awaiting_feedback) -> over
        self.pending = None      # ניחוש שמחכה לפידבק ידני מהמגדיר (רק כש-manualFeedback פעיל)
        self.secret = None
        self.guesses = []        # [{"guess": [...], "black": n, "white": n}, ...]
        self.result = None       # "solved" / "failed" / None
        self.round = 1           # עולה בכל משחק חוזר

    @property
    def guesser(self):
        return 1 - self.maker

    def state_for(self, idx):
        """תמונת מצב שמותאמת לשחקן idx. הקוד הסודי נחשף רק למי שמגדיר אותו, או בסוף."""
        is_maker = idx == self.maker
        reveal = is_maker or self.phase == "over"
        return {
            "type": "state",
            "room": self.code,
            "you": idx,
            "role": "maker" if is_maker else "guesser",
            "phase": self.phase,
            "round": self.round,
            "settings": self.settings,
            "players": [
                {"name": p.name, "wins": p.wins, "connected": p.connected}
                for p in self.players
            ],
            "guesses": self.guesses,
            "pending": self.pending,
            "result": self.result,
            "secret": self.secret if reveal else None,
        }

    async def broadcast(self):
        for idx, p in enumerate(self.players):
            await send(p, self.state_for(idx))


async def send(player, payload):
    """שליחה בטוחה: אם החיבור נפל, פשוט מתעלמים."""
    if player.connected and player.ws is not None and not player.ws.closed:
        try:
            await player.ws.send_json(payload)
        except ConnectionError:
            pass


rooms = {}   # קוד חדר -> Room


async def detach(room, player):
    """שחקן עזב את החדר (יציאה, או התנתקות). המקום שלו נשמר, ואפשר לחזור לאותו חדר."""
    player.connected = False
    player.ws = None
    if any(p.connected for p in room.players):
        await room.broadcast()      # מעדכנים את היריב שהשחקן התנתק
    else:
        rooms.pop(room.code, None)  # שניהם עזבו: מוחקים את החדר


def record_guess(room, guess, black, white):
    """שומר ניחוש עם הפידבק האמיתי שלו, ובודק אם המשחק נגמר."""
    s = room.settings
    room.guesses.append({"guess": guess, "black": black, "white": white})
    room.pending = None
    if black == s["codeLength"]:
        room.result = "solved"
        room.phase = "over"
        room.players[room.guesser].wins += 1
    elif len(room.guesses) >= s["maxGuesses"]:
        room.result = "failed"
        room.phase = "over"
        room.players[room.maker].wins += 1
    else:
        room.phase = "guessing"


def new_room_code():
    # בלי O/0/I/1 כדי שלא יתבלבלו בהקלדה
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    while True:
        code = "".join(random.choice(alphabet) for _ in range(4))
        if code not in rooms:
            return code


def validate_settings(raw):
    """בודק ומנקה הגדרות שהתקבלו מהלקוח. מחזיר dict או None אם לא תקין."""
    try:
        s = {
            "numColors": int(raw["numColors"]),
            "codeLength": int(raw["codeLength"]),
            "maxGuesses": int(raw["maxGuesses"]),
            "allowDuplicates": bool(raw["allowDuplicates"]),
            "manualFeedback": bool(raw.get("manualFeedback", False)),
        }
    except (KeyError, TypeError, ValueError):
        return None
    if not (MIN_COLORS <= s["numColors"] <= MAX_COLORS):
        return None
    if not (MIN_LEN <= s["codeLength"] <= MAX_LEN):
        return None
    if not (MIN_GUESSES <= s["maxGuesses"] <= MAX_GUESSES):
        return None
    if not s["allowDuplicates"] and s["codeLength"] > s["numColors"]:
        return None
    return s


# ---------------------------------------------------------------------------
# WebSocket: טיפול בחיבור של לקוח אחד
# ---------------------------------------------------------------------------
async def ws_handler(request):
    ws = web.WebSocketResponse(heartbeat=20, max_msg_size=64 * 1024)
    await ws.prepare(request)
    # מאחורי פרוקסי (כמו באחסון בענן) request.remote הוא כתובת הפרוקסי,
    # לא של המשתמש האמיתי - הכתובת האמיתית מגיעה בכותרת הזו, אם קיימת.
    forwarded = request.headers.get("X-Forwarded-For")
    ip = forwarded.split(",")[0].strip() if forwarded else (request.remote or "?")

    me_key = None    # מפתח המשתמש המחובר בחיבור הזה (None = עוד לא התחבר)
    room = None      # החדר שהלקוח הזה נמצא בו
    me = None        # אובייקט Player שלו

    async def error(text):
        await ws.send_json({"type": "error", "message": text})

    async def auth_error(text):
        await ws.send_json({"type": "auth_error", "message": text})

    try:
        async for raw in ws:
            if raw.type != WSMsgType.TEXT:
                continue
            try:
                msg = json.loads(raw.data)
                kind = msg.get("type")
            except (ValueError, AttributeError):
                continue

            # ---------------- הרשמה והתחברות (מותר לפני שמחוברים) ----------------
            if kind in ("register", "login"):
                if me_key is not None:
                    await auth_error("כבר מחוברים.")
                    continue
                username, password = msg.get("username"), msg.get("password")
                if not isinstance(username, str) or not isinstance(password, str):
                    await auth_error("הפרטים לא תקינים.")
                    continue
                username = username.strip()

                if kind == "register":
                    ok, text = await do_register(username, password)
                    if ok:
                        await ws.send_json({"type": "register_ok", "message": text})
                    else:
                        await auth_error(text)
                    continue

                ok, text, key = await do_login(username, password, ip)
                if not ok:
                    await auth_error(text)
                    continue
                me_key = key
                online_users[key] = ws
                rec = users[key]
                await ws.send_json({
                    "type": "auth_ok",
                    "username": rec["username"],
                    "is_admin": rec["is_admin"],
                })
                if rec["is_admin"]:
                    admin_sockets.add(ws)
                    await ws.send_json({"type": "admin_users", "users": user_list()})

            # ---------------- כל מה שמעבר לכאן דורש התחברות ----------------
            elif me_key is None:
                await error("צריך להתחבר קודם.")

            # ---------------- פעולות מנהל ----------------
            elif isinstance(kind, str) and kind.startswith("admin_"):
                rec = users.get(me_key)
                if not rec or not rec["is_admin"]:
                    await error("אין הרשאה.")
                    continue
                target_name = msg.get("username")
                target = users.get(user_key(target_name)) if isinstance(target_name, str) else None

                if kind == "admin_list":
                    await ws.send_json({"type": "admin_users", "users": user_list()})
                elif target is None:
                    await error("המשתמש לא נמצא.")
                elif kind == "admin_approve":
                    target["approved"] = True
                    await save_users()
                    await push_admin_list()
                elif kind == "admin_delete":
                    if target["is_admin"]:
                        await error("אי אפשר למחוק חשבון מנהל.")
                        continue
                    key = user_key(target["username"])
                    del users[key]
                    await save_users()
                    kicked = online_users.get(key)
                    if kicked is not None and not kicked.closed:
                        await kicked.close()   # מנתקים אותו מיד
                    await push_admin_list()

            # ---------------- יצירת חדר ----------------
            elif kind == "create":
                if room:
                    await error("אתה כבר נמצא בחדר.")
                    continue
                settings = validate_settings(msg.get("settings") or {})
                if settings is None:
                    await error("ההגדרות לא תקינות.")
                    continue
                room = Room(new_room_code(), settings)
                me = Player(users[me_key]["username"], ws)
                room.players.append(me)
                rooms[room.code] = room
                await room.broadcast()

            # ---------------- הצטרפות לחדר ----------------
            elif kind == "join":
                if room:
                    await error("אתה כבר נמצא בחדר.")
                    continue
                target_room = rooms.get(str(msg.get("room", "")).strip().upper())
                if target_room is None:
                    await error("לא נמצא חדר עם הקוד הזה.")
                    continue
                name = users[me_key]["username"]

                # קודם בודקים אם זה שחקן שחוזר לחדר שיצא ממנו (השמות ייחודיים ומאומתים)
                slot = next((p for p in target_room.players
                             if not p.connected and p.name == name), None)
                if slot is not None:
                    slot.ws, slot.connected = ws, True
                    me, room = slot, target_room
                elif len(target_room.players) < 2:
                    me = Player(name, ws)
                    target_room.players.append(me)
                    room = target_room
                    room.phase = "setting_code"
                else:
                    await error("החדר מלא.")
                    continue
                await room.broadcast()

            # ---------------- יציאה מהחדר (נשארים מחוברים) ----------------
            elif kind == "leave":
                if room is not None:
                    await detach(room, me)
                    room = me = None

            # ---------------- כל שאר ההודעות דורשות חדר ----------------
            elif room is None:
                await error("קודם צריך ליצור חדר או להצטרף לחדר.")

            else:
                idx = room.players.index(me)
                s = room.settings

                # המגדיר שולח את הקוד הסודי
                if kind == "set_code":
                    if room.phase != "setting_code" or idx != room.maker:
                        await error("עכשיו אי אפשר להגדיר קוד.")
                        continue
                    code = msg.get("code")
                    if not is_int_list(code, s["codeLength"], s["numColors"]):
                        await error("הקוד לא תקין.")
                        continue
                    if not s["allowDuplicates"] and len(set(code)) != len(code):
                        await error("ההגדרות הן ללא כפילויות, אבל בקוד יש צבע שחוזר.")
                        continue
                    room.secret = code
                    room.guesses = []
                    room.pending = None
                    room.result = None
                    room.phase = "guessing"
                    await room.broadcast()

                # המנחש שולח ניחוש
                elif kind == "guess":
                    if room.phase != "guessing" or idx != room.guesser:
                        await error("עכשיו אי אפשר לנחש.")
                        continue
                    guess = msg.get("guess")
                    if not is_int_list(guess, s["codeLength"], s["numColors"]):
                        await error("הניחוש לא תקין.")
                        continue

                    if s["manualFeedback"]:
                        # פידבק ידני: הניחוש מחכה עד שהמגדיר ישלח פידבק
                        room.pending = guess
                        room.phase = "awaiting_feedback"
                        await room.broadcast()
                        continue

                    black, white = feedback(guess, room.secret)
                    record_guess(room, guess, black, white)
                    await room.broadcast()

                # פידבק ידני של המגדיר: השרת מאמת מול הקוד האמיתי
                elif kind == "feedback":
                    if room.phase != "awaiting_feedback" or idx != room.maker:
                        await error("אי אפשר לתת פידבק עכשיו.")
                        continue
                    b, w = msg.get("black"), msg.get("white")
                    if any(isinstance(x, bool) or not isinstance(x, int) or x < 0
                           for x in (b, w)):
                        await error("הפידבק לא תקין.")
                        continue
                    if (b, w) != feedback(room.pending, room.secret):
                        await error("הפידבק לא נכון. בדוק שוב כמה בולים וכמה פגיעות יש.")
                        continue
                    record_guess(room, room.pending, b, w)
                    await room.broadcast()

                # תצוגה מקדימה של המשבצות שהמנחש צובע (רק מועברת ליריב)
                elif kind == "preview":
                    if room.phase == "guessing" and idx == room.guesser:
                        guess = msg.get("guess")
                        if is_int_list(guess, s["codeLength"], s["numColors"], allow_none=True):
                            other = room.players[room.maker]
                            await send(other, {"type": "preview", "guess": guess})

                # משחק חוזר: מחליפים תפקידים
                elif kind == "rematch":
                    if room.phase != "over":
                        continue   # הלחיצה של השחקן השני מגיעה אחרי שכבר התחלנו, מתעלמים
                    room.maker = room.guesser
                    room.secret = None
                    room.guesses = []
                    room.pending = None
                    room.result = None
                    room.round += 1
                    room.phase = "setting_code"
                    await room.broadcast()

    finally:
        # הלקוח התנתק (סגר את הדפדפן, נפל האינטרנט, וכו')
        admin_sockets.discard(ws)
        if me_key is not None and online_users.get(me_key) is ws:
            del online_users[me_key]
        if room is not None and me is not None:
            await detach(room, me)
    return ws


# ---------------------------------------------------------------------------
# הגשת הקבצים הסטטיים (רק שני הקבצים האלה, כדי לא לחשוף קבצים אחרים, למשל users.json)
# ---------------------------------------------------------------------------
async def index_handler(request):
    return web.FileResponse(os.path.join(BASE_DIR, "index.html"))


async def js_handler(request):
    return web.FileResponse(os.path.join(BASE_DIR, "js.js"))


def lan_ip():
    """מנסה לגלות את כתובת ה-IP של המחשב ברשת המקומית."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))    # לא שולח שום דבר, רק בוחר כרטיס רשת
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        try:
            return socket.gethostbyname(socket.gethostname())
        except OSError:
            return "127.0.0.1"


async def async_main(args):
    # init_db לא עושה כלום אם DATABASE_URL לא מוגדר (מצב מקומי, כמו קודם).
    await init_db()
    await load_users()

    if args.create_admin:
        await create_admin_interactive()
        return
    if not any(u["is_admin"] for u in users.values()):
        await create_admin_interactive()   # הרצה ראשונה: חייבים מנהל

    app = web.Application()
    app.add_routes([
        web.get("/", index_handler),
        web.get("/index.html", index_handler),
        web.get("/js.js", js_handler),
        web.get("/ws", ws_handler),
    ])

    # web.run_app() פותח לולאת asyncio משלו, אבל אנחנו כבר בתוך אחת (כי
    # init_db/load_users הם async) - ולכן מפעילים את השרת "ידנית" עם
    # AppRunner, ונשארים ערים עם await, במקום להחזיר שליטה ל-run_app.
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "0.0.0.0", args.port)
    await site.start()

    ip = lan_ip()
    pending = sum(1 for u in users.values() if not u["approved"])
    storage = "Postgres (ענן)" if db_pool is not None else f"SQLite מקומי ({DB_FILE})"
    print("=" * 56)
    print(" שרת בול פגיעה רץ!")
    print(f" במחשב הזה:        http://localhost:{args.port}")
    print(f" במחשב השני:       http://{ip}:{args.port}")
    print(f" משתמשים: {len(users)}, ממתינים לאישור: {pending}")
    print(f" שמירת משתמשים: {storage}")
    print(" לעצירה: Ctrl+C")
    print("=" * 56)

    await asyncio.Event().wait()   # רץ לנצח, עד שעוצרים עם Ctrl+C


def main():
    parser = argparse.ArgumentParser(description="שרת בול פגיעה")
    # PORT: כך אחסון כמו Render אומר לשרת על איזה פורט להאזין. ברירת המחדל
    # 8765 ממשיכה לעבוד בדיוק כמו קודם במחשב האישי.
    parser.add_argument("--port", type=int, default=int(os.environ.get("PORT", 8765)))
    parser.add_argument("--create-admin", action="store_true",
                        help="יצירת חשבון מנהל (או איפוס הסיסמה שלו) ויציאה")
    args = parser.parse_args()

    try:
        asyncio.run(async_main(args))
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
