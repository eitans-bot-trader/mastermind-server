//  בול פגיעה (Mastermind) - לוגיקת המשחק
//---------------------------------------------------------------------
//    רעיון כללי:
//   * כל צבע מיוצג כאינדקס (מספר) ולא כמחרוזת. קוד סודי = מערך מספרים,
//    למשל [2, 0, 0, 5]. כך כל ההשוואות הן פשוטות ומהירות.
//   * "בול" = אותו צבע באותו מקום. "פגיעה" = צבע נכון במקום שגוי.
//   * במצב "מחשב מנחש" המחשב שומר רשימה של כל הקודים שעדיין אפשריים,
//    ובכל סיבוב מסנן אותה לפי הפידבק שקיבל.
// ‫* חדש: מצב "ברשת" (online)‬
// שני דפדפנים על שני מחשבים מתחברים לשרת
// ‫Python דרך WebSocket‬
// השרת שומר את הקוד הסודי ומחשב את הפידבק,
//    והדפדפנים רק מציירים את תמונת המצב שהשרת שולח (ראו סוף הקובץ).
//   =====================================================================


/* ---------------------------------------------------------------------
   קבועים
   --------------------------------------------------------------------- */

// כל הצבעים האפשריים
// ‫בכל משחק משתמשים רק ב-numColors הראשונים.‬
const baseColors = ["red", "blue", "green", "yellow", "purple", "orange", "brown", "pink"];

// כשנשארו למחשב עד כמות כזו של קודים אפשריים, הוא מריץ חישוב חכם
// ‫(minimax) כדי לבחור את הניחוש הטוב ביותר‬
// ‫החישוב הוא n*n פעולות,‬
// ולכן מעל הסף הוא היה איטי מדי, ואז לוקחים פשוט את הקוד הראשון.
const MINIMAX_THRESHOLD = 400;


/* ---------------------------------------------------------------------
   משתני מצב (state) של המשחק
   --------------------------------------------------------------------- */

let numColors, codeLength, maxGuesses, allowDuplicates;
let gameMode;
let autoComputerFeedback = true;   // האם המחשב מקבל פידבק אוטומטי או ידני
let activeColors = [];             // הצבעים שבשימוש במשחק הנוכחי
let selectedColorIndex = 0;        // הצבע שנבחר כרגע בפיקר
let secretCode = [];               // הקוד הסודי (מערך אינדקסים)
let currentRow = 0;                // השורה הפעילה בלוח (מתחיל ב-0)
let gameActive = false;            // האם המשחק רץ כרגע
let currentGuess = [];             // ‫הניחוש שנבנה כרגע (undefined = משבצת ריקה)‬

// מזהה משחק. עולה ב-1 בכל התחלת משחק.
// ‫למה צריך? במצב "מחשב מנחש" יש setTimeout שמופעל כעבור שנייה.‬
// ‫אם השחקן לוחץ "התחל משחק" בזמן ההמתנה, ה-timeout הישן היה ממשיך‬
// לנחש בתוך המשחק החדש
// ‫עכשיו כל timeout בודק שהמזהה עדיין שלו.‬
let gameId = 0;


/* ---------------------------------------------------------------------
   אתחול והתחלת משחק
   --------------------------------------------------------------------- */

// מציג את טבלת השיאים ברגע שהדף נטען
document.addEventListener("DOMContentLoaded", renderLeaderboard);

// קורא את ההגדרות מהטופס ובודק אותן
// ‫מחזיר true אם הכול תקין.‬
// (הוצאנו לפונקציה נפרדת כי גם "התחל משחק" וגם "צור חדר" צריכים אותה)
// function = פונקציה (קטע קוד עם שם)
// ‫read = לקרוא, validate = לבדוק תקינות, settings = הגדרות‬
function readAndValidateSettings() {
    // document = הדף
    // ‫getElementById = מצא אלמנט לפי ה-id‬
    // value = מה שכתוב בשדה (טקסט).
    // parseInt = הופך טקסט למספר שלם
    // = שם את התוצאה במשתנה
    numColors = parseInt(document.getElementById("numColors").value);
    codeLength = parseInt(document.getElementById("codeLength").value);
    maxGuesses = parseInt(document.getElementById("maxGuesses").value);
    // ‫כאן בלי parseInt, כי מצב המשחק הוא טקסט ולא מספר‬
    gameMode = document.getElementById("gameMode").value;

    // ‫בודקים שהתיבות קיימות לפני הקריאה (הגנה למקרה שה-HTML ישתנה)‬
    // const = משתנה שלא מחליפים
    // ‫dup = קיצור של duplicates (כפילויות)‬
    const dupCheckbox = document.getElementById("allowDuplicates");
    // תנאי ? א : ב  פירושו: אם התנאי נכון קח את א, אחרת את ב.
    // ‫checked = האם התיבה מסומנת (true כן / false לא)‬
    allowDuplicates = dupCheckbox ? dupCheckbox.checked : true;

    const autoFeedbackCheckbox = document.getElementById("autoComputerFeedback");
    autoComputerFeedback = autoFeedbackCheckbox ? autoFeedbackCheckbox.checked : true;

    // ולידציה
    // ‫הצורה !(x >= a && x <= b) תופסת גם NaN‬
    // ‫(אם השדה ריק, parseInt מחזיר NaN, ושתי ההשוואות נותנות false).‬
    // if = אם
    // ! = לא
    // >= גדול או שווה
    // <= קטן או שווה
    // && = וגם.
    // alert = חלון הודעה
    // return false = יוצאים ומדווחים "לא תקין"
    if (!(numColors >= 2 && numColors <= 8)) { alert("מספר הצבעים חייב להיות בין 2 ל-8"); return false; }
    if (!(codeLength >= 2 && codeLength <= 8)) { alert("אורך הקוד חייב להיות בין 2 ל-8"); return false; }
    if (!(maxGuesses >= 1 && maxGuesses <= 20)) { alert("מספר הניחושים חייב להיות בין 1 ל-20"); return false; }

    // בלי כפילויות אי אפשר לבנות קוד ארוך ממספר הצבעים (אחרת הלולאה
    // ‫ב-generateSecretCode הייתה רצה לנצח).‬
    if (!allowDuplicates && codeLength > numColors) {
        alert("ללא כפילויות, אורך הקוד לא יכול להיות גדול ממספר הצבעים");
        return false;
    }
    // כל הבדיקות עברו: ההגדרות תקינות
    return true;
}

// addEventListener = "תקשיב לאירוע"
// click = לחיצה
// () => { } = פונקציית חץ: מה לעשות כשלוחצים
document.getElementById("startBtn").addEventListener("click", () => {
    // ‫אם הבדיקה החזירה false, יוצאים (return) ולא מתחילים‬
    if (!readAndValidateSettings()) return;

    // מצב רשת מתחיל מהכפתורים "צור חדר" / "הצטרף", לא מכאן
    // === שווה בדיוק
    if (gameMode === "online") return;

    // אין כאן מגבלה על גודל ההגדרות. בהגדרות גדולות מאוד (למשל 8 צבעים
    // ואורך 8) יש הרבה מאוד קודים אפשריים, וזה פשוט ייקח למחשב יותר זמן
    // לנחש
    // ‫ראו ההסבר ליד computerPossibleCodes ו-generateConsistentCodes‬
    // למטה על איך זה נשאר אפשרי בלי להציף את הזיכרון.
    // קריאה לפונקציה שמתחילה את המשחק
    startGame();
});

// ‫start = להתחיל, game = משחק‬
function startGame() {
    leaveOnline();                  // אם היינו בחדר רשת, יוצאים ממנו
    guessHistory = [];
    document.getElementById("tipText").textContent = "";
    gameId++;                       // ‫משחק חדש = מזהה חדש (מבטל timeouts ישנים)‬
    // ‫game active = המשחק פעיל (true = כן)‬
    gameActive = true;
    // current row = השורה הנוכחית
    // סופרים מ-0
    currentRow = 0;
    // baseColors = כל הצבעים
    // ‫slice(0, n) = עותק של n הראשונים‬
    activeColors = baseColors.slice(0, numColors);
    // ‫selected = נבחר, index = מספר המקום ברשימה‬
    selectedColorIndex = 0;
    // הקוד הסודי. [] = מערך (רשימה) ריק
    secretCode = [];
    // ‫new Array(n) = מערך באורך n‬
    // fill(undefined) = ממלא ב"עוד לא נבחר"
    currentGuess = new Array(codeLength).fill(undefined);

    // board = הלוח
    const board = document.getElementById("gameBoard");
    // ‫classList.remove = מוריד class (כאן את אנימציית הניצחון)‬
    board.classList.remove("win-animation");
    board.innerHTML = "";           // מנקים לוח ממשחק קודם

    // המקום שבו בוחרים קוד סודי
    const codeInput = document.getElementById("playerCodeInput");
    codeInput.innerHTML = "";
    // style.display = "none" = מסתיר
    codeInput.style.display = "none";

    clearMessage();
    buildColorPicker();

    // ‫מחליטים מה לבנות לפי מצב המשחק (else if = אחרת, אם)‬
    if (gameMode === "playerVsComputer") {
        // המחשב בוחר קוד והשחקן מנחש
        secretCode = generateSecretCode(allowDuplicates);
        buildFullBoard();
        activateRow(currentRow);
        showMsg("בחר צבע מהפיקר ולחץ על המשבצות לניחוש.");
    }
    else if (gameMode === "playerVsPlayer") {
        // שחקן 1 מגדיר קוד, ואז שחקן 2 מנחש
        buildPlayerCodeInput(false);
        showMsg("שחקן 1 בוחר קוד סודי.");
    }
    else if (gameMode === "computerVsPlayer") {
        // השחקן מגדיר קוד והמחשב מנחש
        buildPlayerCodeInput(true);
        showMsg("בחר קוד סודי למחשב לנחש.");
    }
    else if (gameMode === "computerPaper") {
        // הקוד נשאר אצל השחקן (על דף). המחשב לא מכיר אותו ורק מקבל פידבק.
        buildPaperStart();
    }

    // תוך כדי משחק אין צורך בטופס ההגדרות - מפנים מקום, ונותנים דרך חזרה
    // אליו בלי לרענן את הדף (בדיוק כמו שעושים כבר במשחק ברשת).
    byId("settings").style.display = "none";
    byId("newGameBar").style.display = "block";

    scrollToGameArea();   // גוללים למקום נוח למשחק, בלי שהשחקן יצטרך לגלול ידנית
}

// מחזיר את מסך ההגדרות, ומנקה את מה שנשאר ממשחק מקומי קודם - בדיוק כמו
// ‫leaveRoom, רק עבור משחק מקומי (לא ברשת).‬
function backToSettings() {
    gameActive = false;
    byId("settings").style.display = "";
    byId("newGameBar").style.display = "none";
    byId("gameBoard").innerHTML = "";
    byId("colorPicker").innerHTML = "";
    const c = byId("playerCodeInput");
    c.innerHTML = "";
    c.style.display = "none";
    clearMessage();
    byId("settings").scrollIntoView({ behavior: "smooth", block: "start" });
}
byId("newGameBtn").addEventListener("click", backToSettings);

// ‫גולל בעדינות לאזור בורר הצבעים - הוא תמיד נבנה (buildColorPicker, למעלה)‬
// בלי קשר למצב המשחק, ונמצא בדיוק במקום שבו מתחילה האינטרקציה בפועל.
function scrollToGameArea() {
    // אם כפתור "הגדרות / משחק חדש" מוצג (משחק מקומי), גוללים אליו דווקא -
    // כך הוא נשאר גלוי למעלה, ובורר הצבעים נראה מיד מתחתיו. ברשת, אין
    // ‫כפתור כזה (newGameBar מוסתר), אז גוללים ישר לבורר הצבעים כרגיל.‬
    const bar = document.getElementById("newGameBar");
    const target = (bar && getComputedStyle(bar).display !== "none")
        ? bar
        : document.getElementById("colorPicker");
    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
}

// מסך פתיחה למצב "הקוד על דף": השחקן כותב קוד על דף, ולוחץ כשהוא מוכן.
// ‫secretCode נשאר ריק, כי במצב הזה המערכת לא יודעת מהו הקוד.‬
function buildPaperStart() {
    const container = document.getElementById("playerCodeInput");
    container.innerHTML = "";
    container.style.display = "flex";

    const btn = document.createElement("button");
    btn.textContent = "כתבתי את הקוד על הדף, התחל";
    btn.addEventListener("click", () => {
        container.style.display = "none";
        container.innerHTML = "";
        startComputerGuessing();
    });
    container.appendChild(btn);

    showMsg(`כתוב על דף קוד של ${codeLength} צבעים מתוך הצבעים שבפיקר` +
        (allowDuplicates ? "" : " (בלי צבע שחוזר)") +
        ". המחשב לא רואה אותו, ואתה תיתן פידבק לכל ניחוש.");
}


/* ---------------------------------------------------------------------
   פיקר הצבעים
   --------------------------------------------------------------------- */

// ‫build = לבנות, color picker = בורר צבעים‬
function buildColorPicker() {
    const picker = document.getElementById("colorPicker");
    // innerHTML = התוכן שבתוך האלמנט
    // "" = ריק, כדי לא לבנות כפול
    picker.innerHTML = "";
    // forEach = עבור כל צבע
    // ‫color = הצבע, idx = המספר שלו‬
    activeColors.forEach((color, idx) => {
        // ‫createElement = יוצר אלמנט div חדש (עדיין לא על המסך)‬
        const div = document.createElement("div");
        // ‫className = ה-class‬
        // + מחבר טקסטים
        // ‫לצבע שנבחר מוסיפים גם selected‬
        div.className = "colorOption" + (idx === selectedColorIndex ? " selected" : "");
        // צבע הרקע של העיגול
        div.style.backgroundColor = color;
        // title = הטקסט שמופיע כשהעכבר מעל
        div.title = color;
        // בלחיצה: זוכרים את הצבע ובונים מחדש כדי שההדגשה תעבור אליו
        div.addEventListener("click", () => {
            selectedColorIndex = idx;
            buildColorPicker();     // בונים מחדש כדי לעדכן את ההדגשה
        });
        // appendChild = מוסיף את העיגול לתוך הבורר, ועכשיו רואים אותו
        picker.appendChild(div);
    });
}


/* ---------------------------------------------------------------------
   יצירת קוד סודי
   --------------------------------------------------------------------- */

// ‫generate = ליצור, secret code = קוד סודי‬
// זה הקוד שהמחשב בוחר
function generateSecretCode(allowDup) {
    const code = [];
    // while = כל עוד
    // length = האורך
    // ממשיכים עד שהקוד מלא
    while (code.length < codeLength) {
        // Math.random() = מספר בין 0 ל-1
        // ‫כפול numColors ו-floor (עיגול למטה) = מספר של צבע‬
        const rand = Math.floor(Math.random() * numColors);
        // עם כפילויות: מקבלים כל מספר.
        // ‫בלי כפילויות: אם המספר כבר בקוד, מגרילים שוב (rejection sampling).‬
        // includes = האם כבר נמצא במערך
        if (allowDup || !code.includes(rand)) {
            // push = מוסיף לסוף המערך
            code.push(rand);
        }
    }
    // שורת דיבוג בקונסול. מומלץ למחוק אותה כדי שאי אפשר יהיה לרמות.
    // ‫console.log("קוד סודי:", code.map(i => activeColors[i]));‬
    return code;
}


/* ---------------------------------------------------------------------
   בניית הלוח ושורות
   --------------------------------------------------------------------- */

// בונה את כל שורות הלוח מראש. כולן "נעולות" חוץ מהשורה הפעילה.
// ‫בונה את כל הלוח מראש, בבת אחת - כל שורות הניחוש האפשריות (עד maxGuesses),‬
// ‫כולן "נעולות" מלכתחילה (locked)‬
// ‫רק activateRow, בהמשך, הופכת שורה אחת‬
// (התורנית) ללחיצה בפועל. כך אין צורך להוסיף שורות תוך כדי המשחק.
// build full board = לבנות לוח שלם
function buildFullBoard() {
    const board = document.getElementById("gameBoard");
    board.innerHTML = "";                       // מנקים לוח קודם (אם יש, ממשחק קודם)
    // for = לולאה
    // let r = 0 מתחילים מ-0
    // ‫r < maxGuesses כל עוד‬
    // ‫r++ מוסיפים 1‬
    for (let r = 0; r < maxGuesses; r++) {       // שורה אחת לכל ניסיון מותר
        const row = document.createElement("div");
        row.className = "row";
        // ‫dataset = מידע שמצמידים לאלמנט (data-row)‬
        row.dataset.row = r;                     // "תגית" המספר, כדי שאפשר יהיה למצוא את השורה אחר כך

        for (let c = 0; c < codeLength; c++) {   // תא (עיגול) אחד לכל מקום בקוד
            const cell = document.createElement("div");
            cell.className = "cell locked";       // locked = עדיין לא ניתן ללחיצה
            // ‫col = column, עמודה‬
            cell.dataset.col = c;                 // "תגית" המיקום בתוך השורה
            cell.style.backgroundColor = "lightgray";   // אפור = "ריק, עוד לא נבחר צבע"
            row.appendChild(cell);
        }

        // אזור לנקודות הפידבק (שחור/אפור)
        const feedbackDiv = document.createElement("div");
        // feedback = המשוב: נקודות הבולים והפגיעות
        feedbackDiv.className = "feedback";
        row.appendChild(feedbackDiv);

        // אזור לכפתורים (בדוק / נקה)
        const actionsDiv = document.createElement("div");
        // actions = פעולות (הכפתורים בדוק ונקה)
        actionsDiv.className = "rowActions";
        row.appendChild(actionsDiv);

        board.appendChild(row);
    }
}

// הופך שורה לפעילה: משבצות לחיצות וכפתורי "בדוק" ו"נקה"
// ‫activate = להפעיל, row = שורה‬
// rowIdx = מספר השורה
function activateRow(rowIdx) {
    const board = document.getElementById("gameBoard");
    const rowEl = board.querySelector(`.row[data-row="${rowIdx}"]`);   // ‫מוצאים את השורה לפי data-row‬
    if (!rowEl) return;                                                // אם היא לא קיימת (לא אמור לקרות), יוצאים

    // querySelectorAll = כל האלמנטים שמתאימים
    // ‫".cell" = לפי class‬
    const cells = rowEl.querySelectorAll(".cell");   // כל עיגולי התאים בשורה הזו
    cells.forEach((cell, colIdx) => {
        // remove("locked") = מוריד את הנעילה
        cell.classList.remove("locked");               // מסירים את ה"נעילה" - עכשיו אפשר ללחוץ
        cell.addEventListener("click", () => cellClicked(rowIdx, colIdx));   // מה קורה בלחיצה על התא
    });

    const actionsDiv = rowEl.querySelector(".rowActions");
    actionsDiv.innerHTML = "";   // מנקים, ליתר ביטחון, לפני שמוסיפים את הכפתורים

    const checkBtn = document.createElement("button");
    // textContent = הטקסט שכתוב על הכפתור
    // check = לבדוק
    checkBtn.textContent = "בדוק";
    checkBtn.className = "checkBtn";                                // ‫מחלקת ה-CSS שצובעת אותו ירוק-טורקיז‬
    checkBtn.addEventListener("click", () => onCheckGuess());       // לחיצה -> שולח את הניחוש לבדיקה

    const clearBtn = document.createElement("button");
    // clear = לנקות
    clearBtn.textContent = "נקה";
    clearBtn.className = "clearBtn";
    clearBtn.addEventListener("click", () => clearCurrentRow(rowIdx));   // לחיצה -> מרוקן את השורה הנוכחית

    actionsDiv.appendChild(checkBtn);
    actionsDiv.appendChild(clearBtn);
}

// נועל שורה שנגמרה: אי אפשר ללחוץ עליה והכפתורים נעלמים
function lockRow(rowIdx) {
    const board = document.getElementById("gameBoard");
    const rowEl = board.querySelector(`.row[data-row="${rowIdx}"]`);
    if (!rowEl) return;

    rowEl.querySelectorAll(".cell").forEach(cell => cell.classList.add("locked"));   // כל תא בשורה חוזר ל"נעול"

    const actionsDiv = rowEl.querySelector(".rowActions");
    if (actionsDiv) actionsDiv.innerHTML = "";   // מסירים את הכפתורים - אין יותר מה לעשות בשורה הזו
}

// ‫לחיצה על משבצת: צובעים אותה בצבע שנבחר ושומרים ב-currentGuess‬
// ‫cell = משבצת, clicked = נלחצה‬
// ‫row = שורה, col = עמודה‬
function cellClicked(row, col) {
    // מתעלמים אם המשחק נגמר, או אם זו לא השורה הפעילה
    // || = או. !== לא שווה
    if (!gameActive || row !== currentRow) return;

    // [col] = המקום במערך
    // שומרים שם את מספר הצבע
    currentGuess[col] = selectedColorIndex;    // שומרים את הבחירה במערך הניחוש הנוכחי
    const board = document.getElementById("gameBoard");
    // ‫querySelector = מוצא אלמנט לפי סלקטור של CSS‬
    // ‫${row} = הערך של row בתוך הטקסט‬
    const rowDiv = board.querySelector(`.row[data-row="${row}"]`);
    const cell = rowDiv.querySelector(`.cell[data-col="${col}"]`);   // התא הספציפי שנלחץ
    cell.style.backgroundColor = activeColors[selectedColorIndex];     // צובעים אותו בפועל, על המסך

    sendOnlinePreview();   // במצב רשת: היריב רואה את הצבע מיד (בשאר המצבים לא עושה כלום)
}

function clearCurrentRow(row) {
    if (!gameActive || row !== currentRow) return;
    currentGuess = new Array(codeLength).fill(undefined);   // ‫מערך חדש, כל התאים "ריקים" (undefined)‬
    paintGuessRow(row, currentGuess);                         // מצייר מחדש את השורה - כולה אפורה עכשיו

    sendOnlinePreview();
}


/* ---------------------------------------------------------------------
   בדיקת ניחוש של שחקן
   --------------------------------------------------------------------- */

function onCheckGuess() {
    if (!gameActive) return;        // הגנה: אסור לבדוק אחרי שהמשחק נגמר

    if (currentGuess.includes(undefined)) {
        showMsg("מלא את כל המשבצות לפני הבדיקה.");
        return;
    }

    // במצב רשת השרת מחשב את הפידבק, אז רק שולחים לו את הניחוש
    if (gameMode === "online") {
        onlineSubmitGuess();
        return;
    }

    const fb = feedback(currentGuess, secretCode);
    paintFeedbackRow(currentRow, fb);
    lockRow(currentRow);
    guessHistory.push({ guess: currentGuess.slice(), black: fb.black, white: fb.white });   // ‫בשביל ה-AI‬
    document.getElementById("tipText").textContent = "";

    // ניצחון: כל המקומות הם בולים
    if (fb.black === codeLength) {
        const attempts = currentRow + 1;
        showMsg(`ניצחת ב-${attempts} ניסיונות! הקוד: ` + secretCode.map(i => activeColors[i]).join(" • "), "win");
        gameActive = false;

        document.getElementById("gameBoard").classList.add("win-animation");
        // הקונפטי מגיע מספרייה חיצונית. אם היא לא נטענה, פשוט מדלגים.
        if (typeof confetti === "function") {
            confetti({ particleCount: 120, spread: 80, origin: { y: 0.6 } });
        }

        // טבלת שיאים רק במצב נגד מחשב (במצב שני שחקנים הקוד לא אקראי)
        if (gameMode === "playerVsComputer") {
            setTimeout(() => {
                // אם כבר התחברו בדפדפן הזה, שם המשתמש נכנס לטבלה בלי לשאול
                let playerName = localStorage.getItem("mastermindUser") || prompt("כל הכבוד! הכנס את שמך לטבלת השיאים:", "שחקן") || "אנונימי";
                playerName = playerName.trim().slice(0, 20) || "אנונימי";   // מגבילים אורך
                saveScore(playerName, attempts);
            }, 500);
        }
        return;
    }

    // לא ניצחון, עוברים לשורה הבאה
    currentRow++;

    // נגמרו הניחושים
    if (currentRow >= maxGuesses) {
        showMsg("הפסדת! הקוד היה: " + secretCode.map(i => activeColors[i]).join(" • "), "lose");
        gameActive = false;
        return;
    }

    currentGuess = new Array(codeLength).fill(undefined);
    activateRow(currentRow);
    showMsg("נסה שוב — בחר צבע ולחץ על המשבצות.");
}


/* ---------------------------------------------------------------------
   הלב של המשחק: חישוב פידבק (בולים ופגיעות)
   ---------------------------------------------------------------------
   הכלל: כל צבע בקוד יכול "להיספר" פעם אחת בלבד.
   לכן עובדים בשני מעברים על עותקים, ומסמנים (null) כל תא שכבר נספר:

   מעבר 1 - בולים: אותו ערך באותו מקום. סופרים ומסמנים את שני התאים.
   מעבר 2 - פגיעות: לכל תא שנשאר בניחוש, מחפשים אותו בין התאים שנשארו
            בקוד. אם נמצא, סופרים פגיעה ומסמנים את התא בקוד כמנוצל.

   הסדר חשוב: בולים קודמים לפגיעות, אחרת צבע שכבר "תפס" מקום נכון
   היה נספר פעם נוספת כפגיעה.

   דוגמה: קוד [1,1,2,3], ניחוש [1,2,1,1]
   * מעבר 1: מקום 0 הוא בול. נשארים בניחוש [2,1,1], ובקוד [1,2,3].
   * מעבר 2: 2 נמצא, פגיעה. 1 נמצא, פגיעה. ה-1 האחרון כבר לא מוצא כלום.
   * תוצאה: 1 בול ו-2 פגיעות.

   הפונקציה סימטרית: feedback(a, b) == feedback(b, a).
   המחשב מנצל זאת בסינון הקודים האפשריים.
   (במצב רשת אותו אלגוריתם רץ בשרת, ב-server.py)
   --------------------------------------------------------------------- */
function feedback(guess, code) {
    let black = 0, white = 0;
    const g = guess.slice(), c = code.slice();   // עותקים, כדי לא לפגוע במקור
    const len = g.length;                        // לא תלוי במשתנה גלובלי

    // מעבר 1: בולים
    for (let i = 0; i < len; i++) {
        if (g[i] === c[i]) {
            black++;
            g[i] = c[i] = null;                  // סימון: כבר נספרו
        }
    }

    // מעבר 2: פגיעות
    for (let i = 0; i < len; i++) {
        if (g[i] !== null) {
            const idx = c.indexOf(g[i]);         // מחפשים בין מה שנשאר בקוד
            if (idx !== -1) {
                white++;
                c[idx] = null;                   // התא בקוד נוצל
            }
        }
    }
    return { black, white };
}

// האם שני פידבקים זהים
function sameFeedback(a, b) {
    return a.black === b.black && a.white === b.white;
}


/* ---------------------------------------------------------------------
   ציור: פידבק, ניחוש, הודעות
   --------------------------------------------------------------------- */

// מצייר את נקודות הפידבק (בולים/פגיעות) ליד שורת ניחוש מסוימת
function paintFeedbackRow(row, fb) {
    const board = document.getElementById("gameBoard");
    const rowDiv = board.querySelector(`.row[data-row="${row}"]`);
    if (!rowDiv) return;
    const feedbackDiv = rowDiv.querySelector(".feedback");
    feedbackDiv.innerHTML = "";   // מנקים נקודות קודמות, אם יש (ציור מחדש)

    // קודם הנקודות השחורות (בולים), אחריהן האפורות (פגיעות).
    // הסדר לא מרמז איזו משבצת נכונה, וכך לא מדליפים מידע נוסף.
    for (let i = 0; i < fb.black; i++) {       // נקודה אחת לכל בול
        const dot = document.createElement("div");
        dot.className = "dot black";
        dot.style.backgroundColor = "black";
        feedbackDiv.appendChild(dot);
    }
    for (let i = 0; i < fb.white; i++) {       // נקודה אחת לכל פגיעה
        const dot = document.createElement("div");
        dot.className = "dot white";
        dot.style.backgroundColor = "gray";
        feedbackDiv.appendChild(dot);
    }
}

// מצייר (או מצייר מחדש) את צבעי הניחוש עצמו בשורה - לא את הפידבק
function paintGuessRow(row, guess) {
    const board = document.getElementById("gameBoard");
    const rowDiv = board.querySelector(`.row[data-row="${row}"]`);
    if (!rowDiv) return;
    const cells = rowDiv.querySelectorAll(".cell");
    for (let i = 0; i < codeLength; i++) {       // תא אחד לכל מקום בקוד
        // ‫!= null תופס גם undefined (משבצת ריקה מקומית) וגם null (משבצת ריקה שהגיעה מהשרת)‬
        cells[i].style.backgroundColor =
            guess[i] != null ? activeColors[guess[i]] : "lightgray";   // יש צבע? צובעים; אחרת אפור ("ריק")
    }
}

// show msg = להציג הודעה
// ‫msg = הטקסט, type = סוג (ניצחון / הפסד)‬
function showMsg(msg, type) {
    const el = document.getElementById("message");
    // ‫el = קיצור של element, אלמנט‬
    el.textContent = msg;
    // ‫הצבעים האלה (לא CSS) כי זהו style inline, שתמיד גובר על חוקי #message‬
    // ‫ב-CSS - עודכנו כדי להישאר קריאים על הרקע הכהה החדש של הדף.‬
    // style.color = צבע הטקסט
    // ‫else if = אחרת אם, else = בכל מקרה אחר‬
    if (type === "win") el.style.color = "#06c293";
    else if (type === "lose") el.style.color = "#ff4d6d";
    else el.style.color = "#ffffff";
}
function clearMessage() { document.getElementById("message").textContent = ""; }


/* ---------------------------------------------------------------------
   הגדרת קוד סודי על ידי שחקן (מצבי "שני שחקנים" ו"מחשב מנחש")
   --------------------------------------------------------------------- */

// בונה שורת עיגולים "זמנית" שבה השחקן בוחר קוד סודי (לא חלק מהלוח הרגיל) -
// למצב "שני שחקנים" (שחקן 2 יודע את הקוד) ול"מחשב מנחש" (המחשב לא רואה אותו).
// player code input = הזנת קוד על ידי שחקן
// forComputer = האם המחשב ינחש
function buildPlayerCodeInput(forComputer) {
    const container = document.getElementById("playerCodeInput");
    container.innerHTML = "";              // מנקים שאריות מבנייה קודמת
    // display = "flex" = מציג את התאים בשורה
    container.style.display = "flex";      // ‫האזור הזה מתחיל כ-display:none ב-CSS, כאן מגלים אותו‬
    currentGuess = new Array(codeLength).fill(undefined);   // הקוד שבבנייה - מתחיל ריק לגמרי

    for (let i = 0; i < codeLength; i++) {    // תא אחד לכל מקום בקוד
        const cell = document.createElement("div");
        cell.className = "cell";
        cell.dataset.idx = i;                  // "תגית" המיקום, כדי לדעת איזה תא נלחץ
        cell.style.backgroundColor = "#ccc";    // אפור בהתחלה - "עוד לא נבחר צבע"
        cell.addEventListener("click", () => {
            // אם המשחק לא פעיל, לא עושים כלום
            if (!gameActive) return;
            currentGuess[i] = selectedColorIndex;              // שומרים את הבחירה
            cell.style.backgroundColor = activeColors[selectedColorIndex];   // וצובעים את התא בפועל
        });
        container.appendChild(cell);
    }

    const btn = document.createElement("button");
    // הטקסט בכפתור לפי המצב: תנאי ? א : ב
    btn.textContent = forComputer ? "התחל ניחוש מחשב" : "הגדר קוד סודי";
    btn.style.marginRight = "15px";
    btn.addEventListener("click", () => {
        // includes(undefined) = יש תא שעוד לא נבחר
        if (currentGuess.includes(undefined)) { alert("מלא את כל התאים לפני אישור."); return; }   // תא ריק שנשאר

        // בלי כפילויות: מוודאים שהקוד שהשחקן בחר באמת בלי כפילויות.
        // (במקור לא נבדק, וזה גרם לחוסר עקביות עם הכלל שהוגדר.)
        // Set = אוסף בלי כפילויות
        // אם הגודל שלו קטן מהאורך, יש צבע שחוזר
        if (!allowDuplicates && new Set(currentGuess).size !== currentGuess.length) {
            alert("בחרת הגדרה ללא כפילויות, אבל בקוד יש צבע שחוזר.");
            return;
        }

        // slice() = עותק של המערך
        secretCode = currentGuess.slice();   // "מצלמים" עותק - הקוד הסודי הסופי, נעול מעכשיו
        currentRow = 0;                       // מתחילים לנחש משורה 0

        // ‫תיקון באג חשוב: currentGuess עדיין החזיק את הקוד הסודי!‬
        // בלי האיפוס, שחקן 2 היה מתחיל עם הקוד הנכון מולא מראש, ולחיצה
        // על "בדוק" הייתה נותנת ניצחון מיידי.
        currentGuess = new Array(codeLength).fill(undefined);

        container.style.display = "none";   // מסתירים את בורר הקוד הסודי - כבר לא צריך אותו
        if (forComputer) {
            startComputerGuessing();          // המחשב מתחיל לנחש את מה שהוגדר כרגע
        } else {
            buildFullBoard();                 // בונים את הלוח הרגיל לשחקן 2
            activateRow(currentRow);
            showMsg("שחקן 2 מנחש.");
        }
    });
    container.appendChild(btn);
}


/* ---------------------------------------------------------------------
   טבלת שיאים (localStorage)
   --------------------------------------------------------------------- */

// ‫קורא את טבלת השיאים מ-localStorage (האחסון הקבוע של הדפדפן, לא קשור לשרת)‬
function getScores() {
    // ‫try/catch: אם הנתונים ב-localStorage פגומים, JSON.parse זורק שגיאה‬
    // והדף כולו היה נתקע. כך פשוט מתחילים מטבלה ריקה.
    try {
        const scores = localStorage.getItem("mastermindScores");   // ‫מחרוזת טקסט, או null אם אין עדיין‬
        return scores ? JSON.parse(scores) : [];                    // הופכים בחזרה למערך, או מתחילים ריק
    } catch (e) {
        return [];
    }
}

// ‫שומר ניצחון חדש בטבלת השיאים (ב-localStorage, לא בשרת - שייך רק לדפדפן הזה)‬
function saveScore(name, attempts) {
    const scores = getScores();   // כל השיאים הקיימים, כמערך

    // שומרים גם את ההגדרות. ניצחון ב-2 צבעים ו-2 משבצות קל בהרבה
    // מניצחון ב-8 צבעים ו-8 משבצות, ובלי המידע הזה ההשוואה לא הוגנת.
    const config = `${numColors} צבעים · אורך ${codeLength} · ${allowDuplicates ? "עם" : "בלי"} כפילויות`;

    scores.push({ name, attempts, config });          // מוסיפים את השיא החדש לרשימה
    scores.sort((a, b) => a.attempts - b.attempts);   // פחות ניסיונות = מקום גבוה יותר
    const topScores = scores.slice(0, 5);             // רק חמשת הטובים
    localStorage.setItem("mastermindScores", JSON.stringify(topScores));   // שומרים בחזרה
    renderLeaderboard();                               // מציירים את הטבלה מחדש עם הנתון החדש
}

// מצייר את טבלת השיאים כולה מחדש, לפי מה ששמור כרגע
function renderLeaderboard() {
    const scoresBody = document.getElementById("scoresBody");
    if (!scoresBody) return;

    const scores = getScores();
    scoresBody.innerHTML = "";   // מנקים את הטבלה לפני שמציירים אותה מחדש

    if (scores.length === 0) {                 // אין עדיין אף שיא
        scoresBody.innerHTML = `<tr><td colspan="3">אין שיאים עדיין. הצג את היכולות שלך!</td></tr>`;
        return;
    }

    scores.forEach((score, index) => {   // שורה אחת בטבלה לכל שיא
        const row = document.createElement("tr");

        const rankTd = document.createElement("td");
        // מדליה לשלושת המקומות הראשונים, ומספר רגיל לכל השאר
        const medals = ["🥇", "🥈", "🥉"];
        rankTd.textContent = medals[index] ? `${medals[index]} ${index + 1}` : index + 1;

        // ‫תיקון אבטחה (XSS): במקור השם הוכנס ישירות ל-innerHTML, כך שמי שהקליד‬
        // ‫<script> או <img onerror=...> כשם היה מריץ קוד‬
        // ‫textContent מציג‬
        // ‫כל תו כטקסט רגיל ולא מפרש אותו כ-HTML.‬
        const nameTd = document.createElement("td");
        nameTd.textContent = score.name;
        if (score.config) {                     // ‫שיאים ישנים, משלב לפני התיקון, אולי בלי config‬
            const small = document.createElement("div");
            small.textContent = score.config;
            small.style.fontSize = "0.75em";
            small.style.color = "#777";
            nameTd.appendChild(small);
        }

        const attemptsTd = document.createElement("td");
        attemptsTd.textContent = score.attempts;

        row.appendChild(rankTd);
        row.appendChild(nameTd);
        row.appendChild(attemptsTd);
        scoresBody.appendChild(row);
    });
}

// ‫נקראת מתוך onclick בקובץ ה-HTML, ולכן חייבת להיות פונקציה גלובלית‬
function resetLeaderboard() {
    if (confirm("האם אתה בטוח שברצונך למחוק את טבלת השיאים?")) {   // חוסם עד שהמשתמש עונה
        localStorage.removeItem("mastermindScores");                  // מוחק את כל השיאים השמורים
        renderLeaderboard();                                           // מצייר טבלה ריקה
    }
}


/* =====================================================================
   המחשב מנחש
   ---------------------------------------------------------------------
   האסטרטגיה: "סינון עקבי" (consistent guess) בתוספת minimax.

   1. מייצרים רשימה של כל הקודים האפשריים.
   2. בוחרים ניחוש מתוך הרשימה.
   3. מקבלים פידבק (אוטומטי, או ידני מהשחקן).
   4. משאירים ברשימה רק קודים שאילו היו הסוד, הניחוש היה מקבל בדיוק את
      אותו פידבק. כל השאר בהכרח אינם הסוד ולכן נזרקים.
   5. חוזרים לשלב 2.

   הסוד האמיתי תמיד נשאר ברשימה (הוא עקבי עם כל הפידבקים שנתנו עליו),
   והרשימה מתכווצת בכל סיבוב, עד שנשאר קוד אחד.
   ===================================================================== */

// כל הקודים שעדיין יכולים להיות הסוד
// null = עוד לא נבנתה בכלל (לפני
// שהתקבל פידבק על הניחוש הראשון - ראו ההסבר למטה למה).
let computerPossibleCodes = null;
let computerCurrentGuess = [];    // הניחוש האחרון של המחשב

function startComputerGuessing() {
    // שימו לב: לא מייצרים כאן את כל הקודים האפשריים מראש. בהגדרות גדולות
    // (הרבה צבעים ואורך קוד גדול) זו יכולה להיות רשימה של מיליוני קודים,
    // וזה היה תופס המון זיכרון ולוקח זמן עוד לפני שהמשחק בכלל התחיל.
    // ‫במקום זה מתחילים בניחוש פתיחה חכם (openingGuess) שלא צריך רשימה‬
    // כזו בכלל, ובונים את הרשימה רק אחרי שמתקבל עליו פידבק אמיתי - ראו
    // generateConsistentCodes.
    computerPossibleCodes = null;   // מאפסים: עדיין אין רשימת מועמדים
    computerCurrentGuess = null;    // אין עדיין ניחוש קודם
    currentRow = 0;                 // מתחילים משורה 0 בלוח
    gameActive = true;              // ‫מסמנים שהמשחק רץ (נבדק ב-nextComputerGuess)‬
    nextComputerGuess();            // מבקשים את הניחוש הראשון
}

// ‫מייצר ישירות רק את הקודים שמתאימים לפידבק שהתקבל על guess, בלי לייצר‬
// קודם את כל הקודים האפשריים ולסנן אותם אחר כך (זה היה דורש להחזיק
// בזיכרון בו-זמנית גם את כל הקודים וגם את התוצאה המסוננת)
// ‫ה-backtracking‬
// בונה קוד תא אחרי תא, ובודק אותו רק כשהוא שלם - ואם הוא לא מתאים
// לפידבק, הוא פשוט לא נשמר. כך בכל רגע נתון מוחזקת בזיכרון רק הרשימה
// הסופית, שבדרך כלל קטנה בהרבה מכל מרחב הקודים האפשרי, בעיקר אחרי
// ניחוש פתיחה אינפורמטיבי.
function generateConsistentCodes(n, len, allowDup, guess, fb) {
    const res = [];                 // כאן ייאספו הקודים שמתאימים לפידבק
    const arr = [];                 // ‫"קוד בבנייה" - משותף לכל קריאות ה-backtrack‬
    function backtrack() {
        if (arr.length === len) {                                           // קוד מלא - בודקים אותו
            if (sameFeedback(feedback(arr, guess), fb)) res.push(arr.slice()); // מתאים? שומרים עותק
            return;                                                          // אין עוד תאים להוסיף, חוזרים
        }
        for (let c = 0; c < n; c++) {                   // מנסים כל צבע אפשרי בתא הבא
            if (allowDup || !arr.includes(c)) {         // מותר הצבע הזה כאן?
                arr.push(c);                              // מוסיפים אותו לקוד שבבנייה
                backtrack();                               // ממשיכים לבנות את התא הבא
                arr.pop();                                  // חזרה לאחור: מסירים, לנסות צבע אחר באותו תא
            }
        }
    }
    backtrack();                      // מתחילים את הבנייה מקוד ריק
    return res;                       // מחזירים רק את מה שהתאים לפידבק
}

// ‫מחזיר את רשימת הקודים העקביים אחרי ניחוש guess עם פידבק fb, בלי‬
// ‫לשנות את computerPossibleCodes (שימושי כשצריך לבדוק מראש אם הפידבק‬
// ‫בכלל אפשרי, לפני שמחליטים לקבל אותו - ראו showManualFeedbackPrompt).‬
function computeConsistentCodes(guess, fb) {
    if (computerPossibleCodes === null) {   // עוד אין רשימה בכלל (זה הניחוש הראשון)
        return generateConsistentCodes(numColors, codeLength, allowDuplicates, guess, fb); // בונים אותה מאפס
    }
    return computerPossibleCodes.filter(code => sameFeedback(feedback(code, guess), fb));  // יש רשימה: מסננים אותה
}

// ניחוש פתיחה. ב-[0,0,0,0] יש רק צבע אחד, ולכן הפידבק מלמד מעט מאוד.
// לוקחים כל צבע פעמיים ברצף, למשל [0,0,1,1,2,2,3,3] (צבעים לפי מספר, לא
// לפי שם, אז זה כמו "11223344"). ככל שיש יותר צבעים שונים בניחוש, כך
// הפידבק הראשון מחלק את הקודים האפשריים לקבוצות קטנות ושוות יותר -
// וזה חשוב במיוחד כשההגדרות גדולות, כי אין עוד רשימה מוכנה של כל
// ‫הקודים לבחור מתוכה (ראו startComputerGuessing למטה).‬
// בלי כפילויות לא ניתן לחזור על צבע, ולכן לוקחים [0,1,2,3...].
function openingGuess() {
    const guess = [];                      // הניחוש שבבנייה
    if (!allowDuplicates) {                 // בלי כפילויות אי אפשר לחזור על צבע
        for (let i = 0; i < codeLength; i++) guess.push(i);  // אז פשוט 0,1,2,3...
        return guess;
    }
    // ‫כמה צבעים שונים להשתמש בזוגות: לא יותר ממה שיש בכלל (numColors),‬
    // ולא יותר מחצי אורך הקוד (כי כל צבע תופס שני תאים)
    const colorsToUse = Math.max(1, Math.min(numColors, Math.ceil(codeLength / 2)));
    for (let i = 0; i < codeLength; i++) {
        guess.push(Math.floor(i / 2) % colorsToUse);  // 0,0,1,1,2,2... וחוזר חלילה אם צריך
    }
    return guess;
}

// ‫בוחר ניחוש בשיטת minimax (בהשראת האלגוריתם של Knuth).‬
// לכל מועמד בודקים: אם ננחש אותו, לאילו קבוצות ייחתך מרחב האפשרויות
// (קבוצה לכל פידבק אפשרי)? מחפשים את המועמד שהקבוצה הגדולה ביותר שלו
// קטנה ככל האפשר, כלומר "במקרה הגרוע ביותר נשארים עם הכי פחות".
// מועמדים נבחרים רק מתוך הקודים האפשריים, כך שיש לניחוש גם סיכוי לנצח.
function minimaxGuess(candidates) {
    let bestGuess = candidates[0];    // ברירת מחדל: המועמד הראשון
    let bestWorst = Infinity;         // "הכי גרוע עד כה" - מתחילים מהגרוע ביותר האפשרי

    for (const guess of candidates) {              // בודקים כל מועמד בתור ניחוש פוטנציאלי
        const buckets = {};     // מפתח "בולים-פגיעות" -> כמה קודים מקבלים אותו
        let worst = 0;                              // ‫הדלי הכי גדול שנמצא עד כה, עבור guess הנוכחי‬
        for (const code of candidates) {             // מדמים מול כל מועמד אחר
            const fb = feedback(guess, code);         // ‫איזה פידבק היינו מקבלים אילו code היה הסוד‬
            const key = fb.black + "-" + fb.white;    // הופכים את הפידבק למפתח, למשל "1-1"
            buckets[key] = (buckets[key] || 0) + 1;   // מגדילים את המונה של אותו פידבק
            if (buckets[key] > worst) worst = buckets[key]; // עוקבים אחרי הדלי הגדול ביותר
        }
        if (worst < bestWorst) {      // ‫guess הזה טוב יותר מכל מה שבדקנו עד עכשיו?‬
            bestWorst = worst;          // כן: מעדכנים את השיא
            bestGuess = guess;
        }
    }
    return bestGuess;                 // המועמד שבו "הגרוע ביותר" הוא הכי טוב
}

// בוחר את הניחוש הבא של המחשב
function chooseComputerGuess() {
    if (currentRow === 0) return openingGuess();                          // פתיחה חכמה
    if (computerPossibleCodes.length <= MINIMAX_THRESHOLD) {
        return minimaxGuess(computerPossibleCodes);                       // חישוב מדויק
    }
    return computerPossibleCodes[0];                                      // רשימה גדולה: הראשון
}

function nextComputerGuess() {
    if (!gameActive) return;    // המשחק כבר נגמר (ניצחון/הפסד) - לא ממשיכים

    // רשימה ריקה = אין שום קוד שמתאים לכל הפידבקים. זה קורה רק אם נתנו
    // פידבק סותר. (בגרסה זו מאמתים את הפידבק הידני, אז זה כמעט לא יקרה.)
    // ‫null (לפני הניחוש הראשון) לא נספר כ"ריקה" - היא עוד לא נבנתה.‬
    if (computerPossibleCodes !== null && computerPossibleCodes.length === 0) {
        showMsg("המחשב לא הצליח לנחש! (אולי הפידבק שניתן שגוי?)", "lose");
        gameActive = false;
        return;
    }

    computerCurrentGuess = chooseComputerGuess();   // בוחרים את הניחוש הבא
    showComputerGuess(computerCurrentGuess);         // מציירים אותו בלוח

    // מצב "הקוד על דף": אין קוד במערכת להשוות אליו, אז תמיד מבקשים פידבק מהשחקן.
    // גם הניחוש האחרון מקבל פידבק, כי ייתכן שהוא נכון.
    if (gameMode === "computerPaper") {
        showManualFeedbackPrompt(computerCurrentGuess);  // תמיד מבקשים פידבק, גם אם זה היה הניחוש האחרון
        return;
    }

    // המחשב ניחש נכון
    if (arraysEqual(computerCurrentGuess, secretCode)) {
        showMsg(`המחשב ניחש נכון ב-${currentRow + 1} ניסיונות!`, "win");
        gameActive = false;                            // עוצרים את המשחק
        if (typeof confetti === "function") {          // ספריית הקונפטי אולי לא נטענה (למשל בלי אינטרנט)
            confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
        }
        return;
    }

    // זה היה הניחוש האחרון המותר
    if (currentRow >= maxGuesses - 1) {
        showMsg("המחשב לא הצליח במסגרת הניחושים.", "lose");
        gameActive = false;
        return;
    }

    if (autoComputerFeedback) {
        // המערכת מחשבת את הפידבק האמיתי בעצמה
        applyFeedbackAndContinue(feedback(computerCurrentGuess, secretCode), true);  // true = עם השהיה לקריאה
    } else {
        // השחקן מזין את הפידבק בעצמו
        showManualFeedbackPrompt(computerCurrentGuess);
    }
}

// מסנן את הקודים האפשריים לפי הפידבק, עובר לשורה הבאה ומנחש שוב.
// ‫עם delay=true מחכים שנייה (כדי שהשחקן יספיק לראות), אחרת ממשיכים מיד.‬
// ‫במקור הפונקציה הזו התפצלה לשני מסלולים עם קריאות ל-nextComputerGuess‬
// ממקומות שונים. ריכוז הכל כאן מונע קריאה כפולה.
function applyFeedbackAndContinue(fb, delay, precomputed) {
    // ‫שומרים רק קודים X כך ש: אילו X היה הסוד, הניחוש היה מקבל אותו פידבק.‬
    // ‫feedback(X, guess) שווה ל-feedback(guess, X) בגלל הסימטריה.‬
    // אם כבר חישבו את הרשימה למעלה (כדי לבדוק סתירה לפני שמקבלים את
    // ‫הפידבק - ראו showManualFeedbackPrompt), מקבלים אותה כאן כ-precomputed‬
    // כדי לא לחשב את אותו הדבר פעמיים.
    computerPossibleCodes = precomputed !== undefined
        ? precomputed                                      // כבר חושב למעלה - משתמשים בו כמו שהוא
        : computeConsistentCodes(computerCurrentGuess, fb); // עדיין לא חושב - מחשבים עכשיו

    currentRow++;             // עוברים לשורה הבאה בלוח

    if (delay) {                              // true = מחשב ניחש אוטומטית, נותנים רגע לקרוא
        const myGame = gameId;                 // "חותמת" של המשחק הנוכחי
        setTimeout(() => {
            // ‫אם התחיל משחק חדש בינתיים, ה-timeout הזה כבר לא רלוונטי‬
            if (myGame === gameId) nextComputerGuess();   // ממשיכים רק אם עדיין אותו משחק
        }, 1000);                               // שנייה אחת של השהיה
    } else {
        nextComputerGuess();                    // פידבק ידני: ממשיכים מיד, בלי השהיה
    }
}

// פידבק ידני: השחקן מקליד כמה בולים וכמה פגיעות
function showManualFeedbackPrompt(guess) {
    const board = document.getElementById("gameBoard");                     // הלוח כולו
    const rowDiv = board.querySelector(`.row[data-row="${currentRow}"]`);   // שורת הניחוש הנוכחית
    if (!rowDiv) return;                                                    // בלי שורה אין איפה להציג שדות
    let actionsDiv = rowDiv.querySelector(".rowActions");                   // תת-אזור לכפתורים/שדות בשורה
    if (!actionsDiv) {                   // ‫אם עוד לא קיים (showComputerGuess כבר יוצר אחד ריק בדרך כלל)‬
        actionsDiv = document.createElement("div");
        actionsDiv.className = "rowActions";
        rowDiv.appendChild(actionsDiv);
    }
    actionsDiv.innerHTML = "";           // מנקים תוכן קודם, כדי לא להצטבר בלחיצות חוזרות

    if (gameMode === "computerPaper") {
        showMsg(`ניחוש #${currentRow + 1}: ${guess.map(i => activeColors[i]).join(" • ")}. תן פידבק לפי הקוד שעל הדף.`);
    } else {
        showMsg("השחקן מתבקש לתת פידבק לניחוש המחשב.");
    }

    const blackLabel = document.createElement("span");    // תווית "בולים:"
    blackLabel.textContent = "בולים: ";
    const blackInput = document.createElement("input");   // שדה קלט למספר הבולים
    blackInput.type = "number";
    blackInput.min = "0";
    blackInput.max = codeLength;
    blackInput.value = "0";
    blackInput.style.width = "40px";

    const whiteLabel = document.createElement("span");     // תווית "פגיעות:"
    whiteLabel.textContent = "פגיעות: ";
    const whiteInput = document.createElement("input");    // שדה קלט למספר הפגיעות
    whiteInput.type = "number";
    whiteInput.min = "0";
    whiteInput.max = codeLength;
    whiteInput.value = "0";
    whiteInput.style.width = "40px";

    const submitFbBtn = document.createElement("button");  // כפתור לשליחת הפידבק
    submitFbBtn.textContent = "שלח פידבק";
    submitFbBtn.className = "checkBtn";

    submitFbBtn.addEventListener("click", () => {    // מה קורה בלחיצה על "שלח פידבק"
        if (!gameActive) return;                       // המשחק כבר נגמר - מתעלמים

        const black = parseInt(blackInput.value) || 0;  // קוראים את מה שהוקלד (0 אם ריק/לא תקין)
        const white = parseInt(whiteInput.value) || 0;

        if (black + white > codeLength) {    // בדיקת תקינות בסיסית
            alert("סך הבולים והפגיעות לא יכול לעבור את אורך הקוד!");
            return;
        }

        // מצב "הקוד על דף": המערכת לא מכירה את הקוד, ולכן לא יכולה לאמת מול אמת.
        // מה שאפשר לבדוק הוא סתירה: אם אף קוד לא מתאים לכל הפידבקים (כולל זה),
        // סימן שנעשתה טעות באחד מהם.
        if (gameMode === "computerPaper") {
            const fb = { black, white };
            const remaining = computeConsistentCodes(guess, fb);   // מה שעדיין אפשרי עם הפידבק הזה
            if (remaining.length === 0) {                           // אין אף קוד כזה - משהו סותר
                showMsg("הפידבק סותר את הפידבקים הקודמים, ואין קוד שמתאים לכולם. בדוק שוב (או התחל משחק חדש).", "lose");
                return;
            }

            paintFeedbackRow(currentRow, fb);    // מציירים את נקודות הפידבק בשורה
            lockRow(currentRow);                 // נועלים את השורה (אי אפשר לשנות אחרי שנשלחה)

            if (black === codeLength) {          // כל התאים בול = ניצחון
                showMsg(`המחשב ניחש נכון ב-${currentRow + 1} ניסיונות!`, "win");
                gameActive = false;
                if (typeof confetti === "function") {
                    confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
                }
                return;
            }
            if (currentRow >= maxGuesses - 1) {   // נגמרו הניסיונות
                showMsg("המחשב לא הצליח במסגרת הניחושים.", "lose");
                gameActive = false;
                return;
            }
            applyFeedbackAndContinue(fb, false, remaining);   // ממשיכים, עם הרשימה שכבר חושבה
            return;
        }

        // שדרוג: המערכת מכירה את הקוד הסודי, ולכן יכולה לאמת שהפידבק נכון.
        // פידבק שגוי היה מוביל לכך שהמחשב ישליך את הקוד האמיתי ויפסיד
        // מסיבה לא הוגנת. במקום זה מבקשים מהשחקן לתקן.
        const truth = feedback(guess, secretCode);          // הפידבק הנכון, לפי הקוד שבאמת שמור
        if (!sameFeedback(truth, { black, white })) {        // מה שהוקלד לא תואם את האמת
            showMsg("הפידבק לא נכון. בדוק שוב כמה בולים וכמה פגיעות יש.", "lose");
            return;
        }

        paintFeedbackRow(currentRow, { black, white });
        lockRow(currentRow);
        applyFeedbackAndContinue({ black, white }, false);
    });

    actionsDiv.appendChild(blackLabel);   // מחברים את כל האלמנטים שבנינו לדף, בסדר התצוגה הרצוי
    actionsDiv.appendChild(blackInput);
    actionsDiv.appendChild(whiteLabel);
    actionsDiv.appendChild(whiteInput);
    actionsDiv.appendChild(submitFbBtn);
}

// מצייר את ניחוש המחשב כשורה חדשה בלוח
function showComputerGuess(guess) {
    const board = document.getElementById("gameBoard");
    if (currentRow === 0) board.innerHTML = "";   // לוח נקי בניחוש הראשון

    const row = document.createElement("div");    // שורה חדשה בלוח
    row.className = "row";
    row.dataset.row = currentRow;                  // שומרים את מספר השורה, כדי שאפשר יהיה למצוא אותה אחר כך

    guess.forEach(idx => {                           // עבור כל צבע בניחוש
        const cell = document.createElement("div");   // עיגול אחד
        cell.className = "cell locked";                // "locked" = לא ניתן ללחיצה (זה לא ניחוש של השחקן)
        cell.style.backgroundColor = activeColors[idx];
        row.appendChild(cell);
    });

    const fDiv = document.createElement("div");    // אזור ריק לנקודות הפידבק
    fDiv.className = "feedback";
    row.appendChild(fDiv);

    const actionsDiv = document.createElement("div");   // ‫אזור ריק לכפתורים (ימולא ב-showManualFeedbackPrompt אם צריך)‬
    actionsDiv.className = "rowActions";
    row.appendChild(actionsDiv);

    board.appendChild(row);                           // מחברים את כל השורה ללוח בפועל

    // במצב אוטומטי מציירים את הפידבק מיד
    if (autoComputerFeedback && gameMode !== "computerPaper") {
        paintFeedbackRow(currentRow, feedback(guess, secretCode));
    }

    showMsg(`ניחוש #${currentRow + 1}: ${guess.map(i => activeColors[i]).join(" • ")}`);
}

// השוואת מערכים לפי תוכן (=== על מערכים משווה כתובות בזיכרון, לא תוכן)
function arraysEqual(a, b) {
    if (a.length !== b.length) return false;   // אורך שונה = בוודאות לא שווים
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return false;         // נמצא תא שונה - אפשר לעצור מיד
    }
    return true;                                  // כל התאים זהים
}


/* =====================================================================
   משחק ברשת (שני מחשבים, שרת Python, WebSocket)
   ---------------------------------------------------------------------
   איך זה עובד:
   * קודם מתחברים עם שם משתמש וסיסמה. משתמש חדש נרשם, וצריך שהמנהל יאשר
     אותו (המנהל רואה רשימת ממתינים באזור "ניהול משתמשים").
   * אחרי ההתחברות שחקן 1 יוצר חדר ומקבל קוד בן 4 תווים, ושחקן 2 מקליד אותו.
   * ‫מי שיצר את החדר מגדיר קוד סודי (תפקיד "maker"), והשני מנחש ("guesser").‬
     אחרי כל משחק לוחצים "משחק חוזר" והתפקידים מתחלפים.
   * הקוד הסודי נשמר בשרת בלבד. המנחש לא מקבל אותו עד סוף המשחק, והפידבק
     מחושב בשרת, ולכן אי אפשר לרמות דרך הקונסול.
   * ‫בכל שינוי השרת שולח לכל שחקן הודעת "state" מלאה, והדפדפן מצייר מחדש‬
     את הלוח ממנה (renderOnlineState). בנוסף, בזמן שהמנחש צובע משבצות
     נשלחת הודעת "preview", כך שהיריב רואה את הצבעים בזמן אמת.

   הודעות מהדפדפן לשרת:
     register, login, create, join, leave, set_code, guess, preview, rematch,
     admin_list, admin_approve, admin_delete (שלוש האחרונות למנהל בלבד)
   הודעות מהשרת לדפדפן:
     auth_ok, auth_error, register_ok, state, preview, admin_users, error
   ===================================================================== */

let onlineSocket = null;      // ‫חיבור ה-WebSocket הפעיל (או null)‬
let onlineUser = null;        // ‫{ username, isAdmin } אחרי שהתחברנו, אחרת null‬
let onlineState = null;       // תמונת המצב האחרונה שהתקבלה מהשרת
let onlineRenderKey = "";     // ‫מזהה "איזה ניחוש אנחנו בו", כדי לדעת מתי לאפס את currentGuess‬
let onlineConfettiRound = -1; // באיזה משחק כבר זרקנו קונפטי (שלא יחזור על עצמו)

function byId(id) { return document.getElementById(id); }

// מציג/מסתיר את אזור הרשת לפי המצב שנבחר
function updateOnlineVisibility() {
    const isOnline = byId("gameMode").value === "online";
    byId("onlinePanel").style.display = isOnline ? "block" : "none";
    byId("startBtn").style.display = isOnline ? "none" : "block";

    // ‫מציעים את כתובת הדף הנוכחי (host כולל פורט, אם יש)‬
    // זה עובד גם ברשת
    // ‫ביתית (למשל "10.0.1.7:8765") וגם באחסון בענן (למשל "mastermind.onrender.com",‬
    // ‫בלי פורט - החיבור המאובטח https/wss משתמש בפורט הסטנדרטי ממילא).‬
    // ‫זה תמיד נכון כי השרת שמגיש את הדף הזה הוא גם שרת ה-WebSocket.‬
    // אם המשתמש הקליד כתובת בעצמו, לא דורסים אותה.
    const addr = byId("serverAddr");
    if (isOnline && !addr.dataset.edited) {
        addr.value = location.host || "localhost:8765";
    }
}

byId("serverAddr").addEventListener("input", () => { byId("serverAddr").dataset.edited = "1"; });
byId("gameMode").addEventListener("change", updateOnlineVisibility);
updateOnlineVisibility();   // ‫גם בטעינה: הדפדפן לפעמים משחזר את הבחירה האחרונה בלי אירוע change‬

/* ---------- התחברות והרשמה ---------- */

function setAuthMsg(text, ok) {
    const el = byId("authMsg");
    el.textContent = text;                       // ‫textContent: ההודעה לא מפורשת כ-HTML‬
    el.style.color = ok ? "green" : "red";
}

// מחליף בין מסך ההתחברות למסך החדרים (ומציג את אזור המנהל רק למנהל)
function showAuthUi(loggedIn) {
    byId("authSection").style.display = loggedIn ? "none" : "block";
    byId("roomSection").style.display = loggedIn ? "block" : "none";
    if (!loggedIn) byId("adminSection").style.display = "none";
}

function doAuth(kind) {
    const username = byId("authUser").value.trim();
    const password = byId("authPass").value;
    if (!username || !password) { setAuthMsg("הקלד שם משתמש וסיסמה.", false); return; }

    setAuthMsg("", true);
    const send = () => onlineSend({ type: kind, username, password });
    if (onlineSocket && onlineSocket.readyState === WebSocket.OPEN) send();
    else connectOnline(send);
}

byId("loginBtn").addEventListener("click", () => doAuth("login"));
byId("registerBtn").addEventListener("click", () => doAuth("register"));
byId("authPass").addEventListener("keydown", e => { if (e.key === "Enter") doAuth("login"); });

// התנתקות מהחשבון (סוגרת את החיבור)
byId("logoutBtn").addEventListener("click", () => {
    localStorage.removeItem("mastermindUser");
    leaveOnline();
    setAuthMsg("", true);
});

/* ---------- חדרים ---------- */

byId("createRoomBtn").addEventListener("click", () => {
    if (!onlineUser) return;
    if (!readAndValidateSettings()) return;
    const settings = {
        numColors, codeLength, maxGuesses, allowDuplicates,
        manualFeedback: byId("manualFeedbackOnline").checked,
    };
    onlineSend({ type: "create", settings });
});

byId("joinRoomBtn").addEventListener("click", () => {
    if (!onlineUser) return;
    const room = byId("roomCodeInput").value.trim().toUpperCase();
    if (room.length !== 4) { alert("קוד חדר הוא 4 תווים."); return; }
    onlineSend({ type: "join", room });
});

// ‫שולח הודעת JSON לשרת (אם החיבור פתוח)‬
function onlineSend(obj) {
    if (onlineSocket && onlineSocket.readyState === WebSocket.OPEN) {
        onlineSocket.send(JSON.stringify(obj));
    }
}

// ‫פותח חיבור WebSocket לשרת‬
// ‫onOpen רץ ברגע שהחיבור מוכן.‬
function connectOnline(onOpen) {
    // ‫מנקים כתובת שהמשתמש הדביק עם http:// או עם נתיב‬
    let addr = byId("serverAddr").value.trim();
    addr = addr.replace(/^(wss?|https?):\/\//, "").replace(/\/.*$/, "");
    if (!addr) { setAuthMsg("הקלד את כתובת השרת, למשל 192.168.1.20:8765", false); return; }

    leaveOnline();   // סוגרים חיבור קודם, אם היה

    const proto = location.protocol === "https:" ? "wss://" : "ws://";
    let ws;
    try {
        ws = new WebSocket(proto + addr + "/ws");
    } catch (e) {
        setAuthMsg("כתובת השרת לא תקינה.", false);
        return;
    }
    onlineSocket = ws;
    let opened = false;

    ws.onopen = () => { opened = true; onOpen(); };

    ws.onmessage = ev => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }

        switch (msg.type) {
            case "auth_ok":
                onlineUser = { username: msg.username, isAdmin: !!msg.is_admin };
                byId("authPass").value = "";            // לא משאירים סיסמה בשדה
                localStorage.setItem("mastermindUser", msg.username);   // בשביל טבלת השיאים
                byId("loggedInAs").textContent =
                    "מחובר כ-" + msg.username + (msg.is_admin ? " (מנהל)" : "");
                byId("adminSection").style.display = msg.is_admin ? "block" : "none";
                showAuthUi(true);
                break;
            case "auth_error":
                setAuthMsg(msg.message, false);
                break;
            case "register_ok":
                byId("authPass").value = "";
                setAuthMsg(msg.message, true);
                break;
            case "admin_users":
                renderAdminList(msg.users);
                break;
            case "state":
                renderOnlineState(msg);
                break;
            case "preview":
                showOpponentPreview(msg.guess);
                break;
            case "error":
                alert(msg.message);
                // מציירים מחדש מהמצב האחרון (למשל כדי להחזיר את כפתור "בדוק")
                if (onlineState) renderOnlineState(onlineState);
                break;
        }
    };

    ws.onclose = () => {
        if (onlineSocket !== ws) return;   // ‫סגרנו בכוונה (leaveOnline), אין מה להציג‬
        onlineSocket = null;
        onlineUser = null;
        onlineState = null;
        gameActive = false;
        const msg = opened ? "החיבור לשרת נותק." : "לא ניתן להתחבר לשרת. בדוק את הכתובת ושהשרת רץ.";
        showMsg(msg, "lose");
        setAuthMsg(msg, false);
        byId("settings").style.display = "";
        byId("onlineStatus").style.display = "none";
        showAuthUi(false);
    };
}

// מנתק לגמרי מהשרת: סוגר חיבור, מוחק את ההתחברות ומסתיר את שורת המצב
function leaveOnline() {
    if (onlineSocket) {
        const ws = onlineSocket;
        onlineSocket = null;       // ‫קודם מאפסים, כדי ש-onclose יידע שזו יציאה מכוונת‬
        ws.close();
    }
    onlineUser = null;
    onlineState = null;
    onlineRenderKey = "";
    byId("onlineStatus").style.display = "none";
    byId("settings").style.display = "";
    showAuthUi(false);
}

// יוצא מהחדר אבל נשאר מחובר (אפשר ליצור חדר חדש או לחזור לאותו חדר)
function leaveRoom() {
    onlineSend({ type: "leave" });
    onlineState = null;
    onlineRenderKey = "";
    gameActive = false;
    byId("onlineStatus").style.display = "none";
    byId("settings").style.display = "";
    byId("newGameBar").style.display = "none";
    byId("gameBoard").innerHTML = "";
    byId("colorPicker").innerHTML = "";
    const c = byId("playerCodeInput");
    c.innerHTML = "";
    c.style.display = "none";
    clearMessage();
}

/* ---------- ניהול משתמשים (מנהל בלבד) ---------- */

function adminButton(label, cls, onClick) {
    const b = document.createElement("button");
    b.textContent = label;
    b.className = cls;
    b.addEventListener("click", onClick);
    return b;
}

function renderAdminList(list) {
    const box = byId("adminList");
    box.innerHTML = "";

    const pending = list.filter(u => !u.approved);
    const title = document.createElement("div");
    title.style.fontWeight = "bold";
    title.textContent = pending.length
        ? `ממתינים לאישור (${pending.length}):`
        : "אין משתמשים שממתינים לאישור.";
    box.appendChild(title);

    list.forEach((u, i) => {
        // כותרת מפרידה בין הממתינים למאושרים
        if (u.approved && (i === 0 || !list[i - 1].approved)) {
            const sep = document.createElement("div");
            sep.style.cssText = "font-weight:bold;margin-top:12px";
            sep.textContent = "משתמשים מאושרים:";
            box.appendChild(sep);
        }

        const row = document.createElement("div");
        row.className = "admin-row";

        // ‫textContent: שם המשתמש מגיע ממשתמשים אחרים (מניעת XSS)‬
        const who = document.createElement("span");
        who.className = "who";
        who.textContent = u.username + (u.is_admin ? " (מנהל)" : "");
        row.appendChild(who);

        if (!u.approved) {
            row.appendChild(adminButton("אשר", "approve", () =>
                onlineSend({ type: "admin_approve", username: u.username })));
            row.appendChild(adminButton("דחה", "remove", () =>
                onlineSend({ type: "admin_delete", username: u.username })));
        } else if (!u.is_admin) {
            row.appendChild(adminButton("ערוך", "edit", () => {
                const name = prompt("שם משתמש:", u.username);
                if (name === null) return;                       // לחצו על ביטול
                const pass = prompt("סיסמה חדשה (להשאיר ריק כדי לא לשנות):", "");
                if (pass === null) return;
                onlineSend({ type: "admin_edit", username: u.username, new_username: name, new_password: pass });
            }));
            row.appendChild(adminButton("מחק", "remove", () => {
                if (confirm(`למחוק את המשתמש ${u.username}? אם הוא מחובר, הוא ינותק.`)) {
                    onlineSend({ type: "admin_delete", username: u.username });
                }
            }));
        }
        box.appendChild(row);
    });
}

/* ---------- המשחק עצמו ---------- */

// ‫שולח לשרת את הניחוש הנוכחי (הפידבק יחזור בתוך ה-state)‬
function onlineSubmitGuess() {
    onlineSend({ type: "guess", guess: currentGuess.slice() });
    gameActive = false;   // חוסם לחיצה כפולה עד שהשרת עונה
}

// מעדכן את היריב במשבצות שנצבעו עד כה
// ‫undefined הופך ל-null ב-JSON.‬
function sendOnlinePreview() {
    if (gameMode !== "online") return;
    onlineSend({ type: "preview", guess: currentGuess.map(x => (x === undefined ? null : x)) });
}

// המגדיר רואה בזמן אמת את מה שהמנחש צובע בשורה הפעילה
function showOpponentPreview(guess) {
    if (!onlineState || onlineState.phase !== "guessing" || onlineState.role !== "maker") return;
    paintGuessRow(onlineState.guesses.length, guess);
}

// ‫מצייר שורת משבצות קבועה (למשל הקוד הסודי) בתוך #playerCodeInput‬
function showCodeCells(container, code, label) {
    container.style.display = "flex";
    const span = document.createElement("span");
    span.textContent = label;
    container.appendChild(span);
    code.forEach(idx => {
        const cell = document.createElement("div");
        cell.className = "cell locked";
        cell.style.backgroundColor = activeColors[idx];
        container.appendChild(cell);
    });
}

// בניית שורת בחירת הקוד הסודי של המגדיר
function buildOnlineCodeInput() {
    const container = byId("playerCodeInput");
    container.innerHTML = "";
    container.style.display = "flex";
    currentGuess = new Array(codeLength).fill(undefined);

    for (let i = 0; i < codeLength; i++) {
        const cell = document.createElement("div");
        cell.className = "cell";
        cell.style.backgroundColor = "#ccc";
        cell.addEventListener("click", () => {
            currentGuess[i] = selectedColorIndex;
            cell.style.backgroundColor = activeColors[selectedColorIndex];
        });
        container.appendChild(cell);
    }

    const btn = document.createElement("button");
    btn.textContent = "שלח קוד סודי";
    btn.style.marginRight = "15px";
    btn.addEventListener("click", () => {
        if (currentGuess.includes(undefined)) { alert("מלא את כל התאים לפני אישור."); return; }
        if (!allowDuplicates && new Set(currentGuess).size !== currentGuess.length) {
            alert("בחרת הגדרה ללא כפילויות, אבל בקוד יש צבע שחוזר.");
            return;
        }
        onlineSend({ type: "set_code", code: currentGuess.slice() });
        currentGuess = new Array(codeLength).fill(undefined);   // כמו בתיקון הבאג במצב המקומי
    });
    container.appendChild(btn);
}

// פידבק ידני במצב רשת: המגדיר מקליד בולים ופגיעות, והשרת מאמת
function showOnlineFeedbackPrompt(row) {
    const board = byId("gameBoard");
    const rowDiv = board.querySelector(`.row[data-row="${row}"]`);
    if (!rowDiv) return;
    const actionsDiv = rowDiv.querySelector(".rowActions");
    actionsDiv.innerHTML = "";

    function numberInput() {
        const inp = document.createElement("input");
        inp.type = "number";
        inp.min = "0";
        inp.max = codeLength;
        inp.value = "0";
        inp.style.width = "40px";
        return inp;
    }
    const blackInput = numberInput();
    const whiteInput = numberInput();

    const btn = document.createElement("button");
    btn.textContent = "שלח פידבק";
    btn.className = "checkBtn";
    btn.addEventListener("click", () => {
        const black = parseInt(blackInput.value) || 0;
        const white = parseInt(whiteInput.value) || 0;
        if (black < 0 || white < 0 || black + white > codeLength) {
            alert("סך הבולים והפגיעות לא יכול לעבור את אורך הקוד!");
            return;
        }
        onlineSend({ type: "feedback", black, white });
    });

    const bl = document.createElement("span");
    bl.textContent = "בולים: ";
    const wl = document.createElement("span");
    wl.textContent = "פגיעות: ";
    [bl, blackInput, wl, whiteInput, btn].forEach(el => actionsDiv.appendChild(el));
}

// שורת המצב העליונה: חדר, שמות, ניצחונות, תפקיד, וכפתור יציאה
function renderOnlineStatus(st) {
    const bar = byId("onlineStatus");
    bar.innerHTML = "";
    bar.style.display = "flex";

    const me = st.players[st.you];
    const other = st.players[1 - st.you];

    // ‫textContent ולא innerHTML: שם השחקן מגיע מהמשתמש (מניעת XSS)‬
    const info = document.createElement("div");
    let text = `חדר ${st.room} | ${me.name}: ${me.wins}`;
    if (other) text += ` | ${other.name}: ${other.wins}${other.connected ? "" : " (מנותק)"}`;
    text += " | " + (st.role === "maker" ? "אתה מגדיר את הקוד" : "אתה מנחש");
    info.textContent = text;
    bar.appendChild(info);

    const leaveBtn = document.createElement("button");
    leaveBtn.textContent = "יציאה מהחדר";
    leaveBtn.addEventListener("click", leaveRoom);
    bar.appendChild(leaveBtn);
}

// הפונקציה המרכזית: מקבלת תמונת מצב מהשרת ומציירת הכול מחדש
function renderOnlineState(st) {
    onlineState = st;
    gameMode = "online";

    // ההגדרות נקבעות על ידי יוצר החדר, ושני הצדדים מאמצים אותן מהשרת
    numColors = st.settings.numColors;
    codeLength = st.settings.codeLength;
    maxGuesses = st.settings.maxGuesses;
    allowDuplicates = st.settings.allowDuplicates;
    activeColors = baseColors.slice(0, numColors);
    if (selectedColorIndex >= numColors) selectedColorIndex = 0;

    byId("settings").style.display = "none";   // בחדר אין צורך בהגדרות
    byId("newGameBar").style.display = "none"; // זה כפתור של המשחק המקומי, לא רלוונטי כאן
    buildColorPicker();
    renderOnlineStatus(st);

    const board = byId("gameBoard");
    const container = byId("playerCodeInput");
    board.classList.remove("win-animation");
    container.innerHTML = "";
    container.style.display = "none";

    const isMaker = st.role === "maker";
    const other = st.players[1 - st.you];

    // ---- שלב 1: מחכים ליריב ----
    if (st.phase === "waiting") {
        gameActive = false;
        board.innerHTML = "";
        showMsg(`ממתין ליריב... קוד החדר: ${st.room} (תן אותו לשחקן השני)`);
        return;
    }

    // ---- שלב 2: המגדיר בוחר קוד סודי ----
    if (st.phase === "setting_code") {
        gameActive = false;
        board.innerHTML = "";
        onlineRenderKey = "";
        if (isMaker) {
            buildOnlineCodeInput();
            showMsg("בחר קוד סודי ולחץ \"שלח קוד סודי\".");
        } else {
            showMsg(`${other ? other.name : "היריב"} בוחר קוד סודי...`);
        }
        return;
    }

    // ---- שלבים 3-4: ניחושים / סוף משחק ----
    // ‫currentGuess מתאפס רק כשהתקדמנו לניחוש חדש, כדי שעדכון מצב (למשל‬
    // יריב שהתנתק) לא ימחק צבעים שהמנחש כבר שם בשורה.
    const key = st.round + ":" + st.phase + ":" + st.guesses.length;
    if (key !== onlineRenderKey) {
        currentGuess = new Array(codeLength).fill(undefined);
        onlineRenderKey = key;
    }

    buildFullBoard();
    st.guesses.forEach((g, i) => {
        paintGuessRow(i, g.guess);
        paintFeedbackRow(i, { black: g.black, white: g.white });
    });
    currentRow = st.guesses.length;

    // ---- שלב 3.5: פידבק ידני. הניחוש נשלח, ומחכים שהמגדיר יתן פידבק ----
    if (st.phase === "awaiting_feedback") {
        gameActive = false;
        paintGuessRow(currentRow, st.pending);
        if (isMaker) {
            showCodeCells(container, st.secret, "הקוד שלך:");
            showOnlineFeedbackPrompt(currentRow);
            showMsg(`${other ? other.name : "היריב"} ניחש. תן פידבק לניחוש #${currentRow + 1}.`);
        } else {
            showMsg(`ממתין לפידבק מ-${other ? other.name : "היריב"}...`);
        }
        return;
    }

    if (st.phase === "guessing") {
        if (!isMaker) {
            gameActive = true;
            activateRow(currentRow);
            paintGuessRow(currentRow, currentGuess);
            showMsg(`תורך לנחש (ניחוש ${currentRow + 1} מתוך ${maxGuesses}).`);
        } else {
            gameActive = false;
            showCodeCells(container, st.secret, "הקוד שלך:");
            showMsg(`${other ? other.name : "היריב"} מנחש (ניחוש ${currentRow + 1} מתוך ${maxGuesses}).`);
        }
        return;
    }

    // st.phase === "over"
    gameActive = false;
    const solved = st.result === "solved";
    const iWon = solved ? !isMaker : isMaker;
    const secretText = st.secret.map(i => activeColors[i]).join(" • ");

    if (solved) {
        showMsg(isMaker
            ? `היריב ניחש את הקוד ב-${st.guesses.length} ניסיונות.`
            : `ניצחת ב-${st.guesses.length} ניסיונות! הקוד: ${secretText}`, iWon ? "win" : "lose");
    } else {
        showMsg(isMaker
            ? "ניצחת! היריב לא הצליח לנחש."
            : `הפסדת! הקוד היה: ${secretText}`, iWon ? "win" : "lose");
    }

    if (iWon) {
        board.classList.add("win-animation");   // ‫תמיד, בכל render מחדש של מצב הניצחון‬
        if (onlineConfettiRound !== st.round) {  // אבל את פיצוץ הקונפטי עצמו - רק פעם אחת לסיבוב
            onlineConfettiRound = st.round;
            if (typeof confetti === "function") {
                confetti({ particleCount: 120, spread: 80, origin: { y: 0.6 } });
            }
        }
    }

    showCodeCells(container, st.secret, "הקוד הסודי:");
    const rematchBtn = document.createElement("button");
    rematchBtn.textContent = "משחק חוזר (החלפת תפקידים)";
    rematchBtn.style.marginRight = "15px";
    rematchBtn.addEventListener("click", () => onlineSend({ type: "rematch" }));
    container.appendChild(rematchBtn);
}   

/* =====================================================================
   AI קטן: יועץ טיפים
   הוא לא מציץ בקוד הסודי! הוא רואה רק את מה שגם השחקן רואה:
   הניחושים והפידבק. לפיהם הוא פוסל קודים שלא ייתכנו.
   ===================================================================== */

let guessHistory = [];        // ‫[{guess, black, white}] של המשחק המקומי‬
const AI_MAX_CODES = 100000;  // מעבר לזה החישוב איטי מדי בדפדפן

// כל הקודים שמתאימים לכל הפידבקים שהתקבלו עד עכשיו
function aiPossibleCodes(history) {
    const result = [], code = [];
    (function build() {
        if (code.length === codeLength) {
            const fits = history.every(h => sameFeedback(feedback(h.guess, code), h));
            if (fits) result.push(code.slice());
            return;
        }
        for (let c = 0; c < numColors; c++) {
            if (!allowDuplicates && code.includes(c)) continue;
            code.push(c);
            build();
            code.pop();
        }
    })();
    return result;
}

// מדגם אקראי קטן, כדי שהחישוב יהיה מהיר
function aiSample(list, n) {
    if (list.length <= n) return list;
    return Array.from({ length: n }, () => list[Math.floor(Math.random() * list.length)]);
}

// ניחוש טוב = כזה שגם בתשובה הגרועה ביותר משאיר כמה שפחות אפשרויות
function aiBestGuess(candidates) {
    const targets = aiSample(candidates, 500);
    let best = candidates[0], bestWorst = Infinity;
    for (const guess of aiSample(candidates, 100)) {
        const groups = {};
        for (const code of targets) {
            const fb = feedback(guess, code);
            const key = fb.black + "," + fb.white;
            groups[key] = (groups[key] || 0) + 1;
        }
        const worst = Math.max(...Object.values(groups));
        if (worst < bestWorst) { best = guess; bestWorst = worst; }
    }
    return best;
}

const aiNames = code => code.map(i => activeColors[i]).join(" • ");

// טיפ לבוחר הקוד: מדרג את הקוד לפי כמות הצבעים השונים בו
function aiCodeTip(code) {
    if (code.length === 0 || code.includes(undefined)) {
        return allowDuplicates
            ? "לקוד קשה: חזור על צבע אחד או שניים, וערבב את המקומות. מלא את הקוד ולחץ שוב לדירוג."
            : "לקוד קשה: בחר צבעים בסדר לא צפוי, לא לפי הסדר בבורר. מלא את הקוד ולחץ שוב לדירוג.";
    }
    const different = new Set(code).size;
    if (different === 1) return "קוד קל: צבע אחד בלבד מתגלה מהר.";
    if (different < code.length) return "קוד קשה: צבעים חוזרים מבלבלים את המנחש.";
    return allowDuplicates
        ? "קוד בינוני: כל הצבעים שונים. חזרה על צבע תקשה יותר."
        : "קוד טוב. רק ודא שהסדר לא צפוי.";
}

// טיפ למנחש
function aiGuessTip(history) {
    if (history.length === 0) {
        const open = Array.from({ length: codeLength }, (_, i) =>
            allowDuplicates ? Math.floor(i / 2) % numColors : i);
        return "ניחוש פתיחה טוב: " + aiNames(open);
    }
    if (Math.pow(numColors, codeLength) > AI_MAX_CODES) {
        return "המשחק גדול מדי לחישוב. שנה בכל ניחוש רק דבר או שניים, ובדוק איך הפידבק משתנה.";
    }
    const codes = aiPossibleCodes(history);
    if (codes.length === 0) return "אין קוד שמתאים לכל הפידבקים. כנראה אחד מהם שגוי.";

    const lines = ["נשארו " + codes.length + " קודים אפשריים."];
    const out = activeColors.filter((_, c) => !codes.some(code => code.includes(c)));
    if (out.length) lines.push("צבעים שבטוח לא בקוד: " + out.join(", "));
    for (let i = 0; i < codeLength; i++) {
        if (codes.every(code => code[i] === codes[0][i])) {
            lines.push("במקום " + (i + 1) + " בטוח: " + activeColors[codes[0][i]]);
        }
    }
    lines.push("ניחוש מוצע: " + aiNames(aiBestGuess(codes)));
    return lines.join("\n");
}

// מחליט איזה טיפ מתאים למצב הנוכחי
function aiTip() {
    if (gameMode === "online" && onlineState) {
        const st = onlineState;
        if (st.phase === "setting_code" && st.role === "maker") return aiCodeTip(currentGuess);
        if (st.phase === "guessing" && st.role === "guesser") return aiGuessTip(st.guesses);
        return "אין כרגע טיפ, זה התור של היריב.";
    }
    if (byId("playerCodeInput").style.display === "flex" && gameMode !== "computerPaper") {
        return aiCodeTip(currentGuess);
    }
    if (gameActive && (gameMode === "playerVsComputer" || gameMode === "playerVsPlayer")) {
        return aiGuessTip(guessHistory);
    }
    return "טיפים זמינים כשאתה בוחר קוד או מנחש.";
}

const tipsBox = byId("tips"), tipBtn = byId("tipBtn"), tipText = byId("tipText");
tipBtn.addEventListener("click", () => { tipText.textContent = aiTip(); });

// הכפתור עובר לימין שורת הניחוש הפעילה. כשאין שורה פעילה הוא חוזר למקומו למטה.
function placeTip() {
    const cell = byId("gameBoard").querySelector(".cell:not(.locked)");
    if (cell) {
        const row = cell.closest(".row");
        if (tipBtn.parentNode !== row) row.appendChild(tipBtn);
        if (row.nextSibling !== tipText) row.after(tipText);    // הטיפ מופיע מתחת לשורה
    } else if (tipBtn.parentNode !== tipsBox) {
        tipsBox.append(tipBtn, tipText);
    }
}
// ‫MutationObserver מפעיל את placeTip בכל פעם שהלוח משתנה‬
new MutationObserver(placeTip).observe(byId("gameBoard"),
    { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
