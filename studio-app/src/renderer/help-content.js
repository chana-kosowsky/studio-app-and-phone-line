// The Help screen's text (screens/help.js), in both languages with exactly the same structure
// (checked by scripts/tests/help.test.js). Long explanatory text lives here and not in i18n.js,
// so the dictionary stays short; the screen's own labels are in i18n.js as usual.
// Topic: { id, group, title, intro?, blocks: [...] }. Block types:
//   { p }          a paragraph            { h }       a sub-heading
//   { steps: [] }  numbered steps         { list: [] } points
//   { note }       a highlighted remark   { keys: [[key, text], ...] }  the phone keys
// Keep it true to what the app and the line do. When something changes, change it here too.
(function (root) {
  const he = [
    {
      id: 'start', group: 'start', title: 'התחלה: הכנסת המתאמנות',
      intro: 'פעם אחת, בהתחלה: מכניסים את כל המתאמנות, את השיבוצים שלהן ואת מי שחייבת כסף מלפני התוכנה.',
      blocks: [
        { steps: [
          'במסך "מתאמנות" לוחצים "הוספת מתאמנת".',
          'ממלאים שם וטלפון. טלפון נוסף אינו חובה.',
          'בוחרים סוג מנוי ותאריך התחלה. תאריך ההתחלה הוא השיעור הראשון בחבילה שהיא נמצאת בה עכשיו: במנוי 4 שיעורים עד 3 שבועות אחורה, ובמנוי 12 שיעורים עד 11 שבועות אחורה.',
          'בוחרים את השיעורים הקבועים שלה. השיבוץ מתחיל מתאריך ההתחלה.',
          'ב"חוב מלפני התוכנה" כותבים רק מה שהיא חייבת על חבילות שלפני החבילה הנוכחית. אם אין, משאירים ריק.',
          'את החבילה הנוכחית התוכנה מחייבת לבד, בתאריך ההתחלה. אם היא כבר שילמה עליה, רושמים את התשלום במסך "תשלומים". אם לא, היא תופיע בחובות.',
          'לוחצים "שמירה והוספת עוד", וממשיכים לבאה בתור.',
        ] },
        { p: 'דוגמה: היום יום שני 7/12, והיא בקבוצה של יום שני. בחבילה הנוכחית שלה כבר היו שיעורים ב-30/11 וב-7/12. תאריך ההתחלה הוא 30/11, והחיוב הבא יהיה ב-28/12, אחרי 4 שיעורים.' },
        { note: 'אחרי שכולן בפנים: במסך "גיבוי" לוחצים "שמירת רשימה לקו" ומעלים בחדר המחשבים, כדי שהקו יכיר אותן.' },
      ],
    },
    {
      id: 'routine', group: 'daily', title: 'סדר קבוע',
      intro: 'מה כדאי לעשות, ומתי. אין צורך לזכור: התוכנה מזכירה בראש המסך.',
      blocks: [
        { h: 'כל יום' },
        { list: [
          'מסך "היום": מי מגיעה לכל שיעור, ומה יש ביומן.',
          'כל תשלום שקיבלת: "רישום תשלום" במסך "תשלומים".',
          'שיעור פרטי ששולם: לסמן "שולם".',
        ] },
        { h: 'כל שבוע' },
        { list: [
          'גיבוי לדיסק און קי. אם עבר שבוע, מופיעה תזכורת.',
          'אם הייתה תזכורת לעדכן את הקו: לשמור רשימה לקו ולהעלות בחדר המחשבים.',
        ] },
        { h: 'כל חודש' },
        { list: [
          'מסך "חובות": מי חייבת, וכמה סך הכל מגיע לך.',
          'לבדוק שאין שיעורים שלא שולמו ברשימה "שיעורים שלא שולמו".',
        ] },
      ],
    },
    {
      id: 'students', group: 'daily', title: 'מתאמנת חדשה, ניסיון, עזיבה וחזרה',
      blocks: [
        { h: 'שיעור ניסיון' },
        { p: 'מוסיפים מתאמנת עם סוג המנוי "ניסיון" ותאריך הניסיון. אם היא נרשמת, לוחצים "הרשמה למנוי". אם המנוי מתחיל עד סוף השבוע שאחרי הניסיון, מחיר הניסיון מתקזז מהתשלום הראשון. אחרי 30 יום בלי הרשמה היא עוברת לבד ל"עזבו".' },
        { h: 'שינוי מנוי' },
        { p: '"שינוי מנוי" חל מהחידוש הבא, ומופיעה הודעה עם התאריך והסכום. "תיקון" הוא רק לטעות בהזנה.' },
        { h: 'עזיבה' },
        { p: '"עזיבה" עם תאריך. התקופה שכבר התחילה נשארת לתשלום מלא, והמקום שלה בשיעורים מתפנה.' },
        { h: 'חזרה' },
        { p: '"חזרה" שואלת מה קרה: אם היא הפסיקה להגיע ועכשיו חוזרת, מתחיל מנוי חדש. אם העזיבה נרשמה בטעות, המנוי ממשיך.' },
        { note: 'מתאמנת שנוספה בטלפון (תפריט המנהלת, מקש 5) צריכה להיכנס גם לתוכנה, עם אותו מספר טלפון. כך יהיה לה שם בקו.' },
      ],
    },
    {
      id: 'money', group: 'daily', title: 'תשלומים וחובות',
      intro: 'התוכנה לא גובה כסף. היא רק רושמת ומחשבת כמה מגיע לך.',
      blocks: [
        { list: [
          'מנוי הוא מספר שיעורים, לא חודש: 4 שיעורים או 12 שיעורים. גם בחודש שיש בו 5 שבועות, המנוי הוא 4 שיעורים.',
          'כל מתאמנת מחויבת ביום שבו התחילה, ושוב בשיעור הראשון שאחרי שנגמרו השיעורים שלה.',
          'במנוי 4 שיעורים, כל שלושה מנויים רצופים עולים לכל היותר כמו מנוי 12 שיעורים: 200, 200, ואז 80.',
          'מתאמנת שבאה פעמיים בשבוע, לשתי קבוצות, מקבלת שני מנויים נפרדים, וכל אחד מחויב בנפרד.',
          'שיעור שלא התקיים לה, בגלל חג, יום סגור או ביטול שלך שלא תשלימי, לא נספר, ולכן החיוב הבא נדחה בשבוע. שיעור מיוחד שהשתתפה בו נספר כאחד מהשיעורים שלה. בכרטיס שלה רואים את "החיוב הבא".',
          'שיעור פרטי: מחיר, ו"שולם במקום" או "עוד לא שולם". שיעור של מתאמנת שלך נכנס לחוב שלה. מי שמבחוץ מופיעה ב"שיעורים שלא שולמו" עד שמסמנים "שולם".',
        ] },
        { note: 'בכל חלון במסך "חובות" יש חץ קטן שפותח הסבר מה בדיוק החלון כולל.' },
      ],
    },
    {
      id: 'cancel', group: 'daily', title: 'ביטול והזזה של שיעור',
      blocks: [
        { h: 'בתוכנה' },
        { steps: [
          'במסך "היום" או "שיעורים" לוחצים "ביטול" או "הזזה" ליד השיעור.',
          'בביטול בוחרים: "לא אשלים את השיעור" (החיוב של בנות הקבוצה נדחה בשבוע) או "אשלים אותו במרוכז" (החיוב לא נדחה).',
          'אחר כך מעדכנים את הקו. אם רוצים שהמתאמנות ידעו מיד, אפשר לבטל או להזיז גם בטלפון.',
        ] },
        { h: 'בטלפון' },
        { p: 'תפריט המנהלת, מקש 3 לביטול ומקש 4 להזזה. כל בנות הקבוצה מקבלות צינתוק.' },
        { note: 'ביטול או הזזה בטלפון לא מגיעים לתוכנה. כדי שהחיובים יהיו נכונים, עושים את אותו דבר גם בתוכנה.' },
        { p: 'בערב תשעה באב שיעורי הערב מבוטלים לבד. אם רוצים לבטל גם את שיעורי הבוקר, משתמשים בביטול רגיל.' },
      ],
    },
    {
      id: 'special', group: 'daily', title: 'שיעור מיוחד והיפופרסיב',
      intro: 'שיעור חד-פעמי שהמתאמנות נרשמות אליו בקו.',
      blocks: [
        { steps: [
          'ביומן לוחצים "הוספה ליומן", ובוחרים "שיעור מיוחד" או "היפופרסיב".',
          'ממלאים תאריך, שעה ומספר מקומות. בהיפופרסיב גם את המפגש השני.',
          'מעדכנים את הקו. כדי שהמתאמנות יקבלו צינתוק, שולחים אותו מהטלפון: תפריט המנהלת, מקש 0.',
          'בטלפון שומעים מי נרשמה, ומוסיפים אותה בתוכנה ב"הוספת משתתפת". רק כך נכנס החיוב.',
        ] },
        { list: [
          'היפופרסיב: 350 ש"ח לשני המפגשים. מתאמנת שלך: הסכום נכנס לחוב שלה. מי שמבחוץ: מופיעה בחובות עד שמסמנים "שולם".',
          'שיעור מיוחד, למשל בחנוכה: מי שהשתתפה, החיוב שלה לא נדחה. מי שלא, נדחה בשבוע.',
          'ההרשמה נסגרת כשאת סוגרת אותה, כשהמקומות נגמרים, או כשהשיעור מתחיל.',
          'להסיר משתתפת: מסירים אותה בתוכנה, והקו מסיר אותה בעדכון הבא. אפשר גם מהטלפון, בתפריט שלך (0, ואז 3). אם היא כבר בתוכנה, מסירים אותה גם שם, כדי שהחיוב יתבטל.',
        ] },
      ],
    },
    {
      id: 'line', group: 'line', title: 'עדכון הקו בחדר המחשבים',
      intro: 'הקו מכיר את המתאמנות והשיעורים רק מהקובץ שמעלים אליו. כשיש שינוי שהקו עוד לא יודע עליו, מופיעה תזכורת בראש המסך.',
      blocks: [
        { steps: [
          'חברי דיסק און קי, ובמסך "גיבוי" לחצי "שמירת רשימה לקו".',
          'בחדר המחשבים פתחי את דף ההעלאה (הכתובת כתובה במסך "גיבוי").',
          'בחרי את הקובץ מהדיסק און קי, הקלידי את הסיסמה, ולחצי להעלאה.',
          'כשכתוב שהרשימה עלתה לקו, מחקי את הקובץ מהדיסק און קי. יש בו שמות וטלפונים.',
        ] },
        { note: 'ביטולים, השלמות והרשמות שהמתאמנות עשו בטלפון נשארים בקו. ההעלאה לא מוחקת אותם.' },
      ],
    },
    {
      id: 'phone', group: 'line', title: 'התפריט שלך בקו',
      intro: 'מתקשרים מהטלפון שלך ומקישים את הקוד בן 4 הספרות.',
      blocks: [
        { keys: [
          ['1', 'מי מגיעה לשיעור, בשמות'],
          ['2', 'מקומות פנויים'],
          ['3', 'ביטול שיעור, או החזרת שיעור שביטלת בטלפון'],
          ['4', 'הזזת שיעור: יום (1 עד 6) ושעה בארבע ספרות'],
          ['5', 'הוספה או הסרה של מתאמנת בשיעור, לפי טלפון'],
          ['6', 'הקלטת הודעה למתאמנות (ואפשר לשלוח צינתוק לכולן), שמיעה ומחיקה'],
          ['7', 'שמיעת התפריט של המתאמנות, כהדגמה. שום דבר לא נשמר'],
          ['8', 'הקלטת המשפטים של הקו בקול שלך'],
          ['9', 'בקשות לשיחה שהשאירו בקו המידע'],
          ['0', 'שיעורים עם הרשמה: מי נרשמה, צינתוק, סגירה, הסרת משתתפת, ופתיחת שיעור חדש'],
        ] },
      ],
    },
    {
      id: 'lineMap', group: 'line', title: 'מה המתאמנות שומעות',
      blocks: [
        { h: 'מתאמנת רשומה' },
        { keys: [
          ['1', 'ביטול שיעור, עד 10 דקות אחרי שהתחיל'],
          ['2', 'שיעור השלמה: ביטול אחד מזכה בהשלמה אחת, עד חודש מהשיעור שבוטל. מי שרוצה לחזור לשיעור שביטלה, אחרי שכבר קבעה עליו השלמה, צריכה לבטל קודם את ההשלמה'],
          ['3', 'הודעות ממך'],
          ['4', 'הרשמה לשיעור מיוחד או להיפופרסיב, רק כשיש שיעור פתוח'],
        ] },
        { h: 'מספר לא רשום, או מתאמנת בניסיון' },
        { keys: [
          ['1', 'מערכת השעות, בלי מקומות פנויים ובלי מחירים'],
          ['2', 'השארת שם. את שומעת את הבקשות במקש 9 בתפריט שלך'],
        ] },
        { note: 'כשמתפנה מקום בשיעור מלא, מי שברשימת ההמתנה מקבלת צינתוק, עד 10 דקות לפני השיעור.' },
      ],
    },
    {
      id: 'backup', group: 'when', title: 'גיבוי לדיסק און קי',
      intro: 'התוכנה שומרת הכל לבד, בשני מקומות במחשב. הגיבוי לדיסק און קי שומר עליך אם המחשב עצמו נתקע או נגנב.',
      blocks: [
        { steps: [
          'חברי דיסק און קי.',
          'במסך "גיבוי" לחצי "גיבוי לדיסק און קי" ובחרי את הדיסק און קי.',
          'בפעם הראשונה בוחרים סיסמה. היא מוצגת במסך הגיבוי, ובלעדיה אי אפשר לפתוח את הגיבוי במחשב אחר.',
        ] },
        { p: '"שחזור מגיבוי" משמש רק אם המידע בתוכנה אבד או השתבש. לפני שחזור נשמר עותק של המצב הנוכחי.' },
      ],
    },
    {
      id: 'problem', group: 'when', title: 'משהו לא עבד',
      blocks: [
        { list: [
          'אם הופיעה ההודעה "משהו לא עבד", הפרטים כבר נשמרו. אפשר להמשיך לעבוד.',
          'אם זה חוזר, פני לאחראית על התוכנה.',
          'אם היא מבקשת: במסך "הגדרות", בחלק "לתחזוקה", לוחצים "שמירת הפרטים לתחזוקה" ושומרים לדיסק און קי.',
          'אם התוכנה לא נפתחת או המידע נראה לא נכון, לא לשחזר לבד. קודם לפנות לאחראית.',
        ] },
      ],
    },
    {
      id: 'shortcut', group: 'when', title: 'קיצור דרך בשולחן העבודה',
      intro: 'אם הסמל של התוכנה נמחק משולחן העבודה, אפשר ליצור אותו מחדש. התוכנה והמידע לא נפגעים.',
      blocks: [
        { steps: [
          'פותחים את "סייר הקבצים" ונכנסים לתיקייה של התוכנה. בדרך כלל היא בכונן C, ושמה Studio Demo.',
          'לוחצים לחיצה ימנית על "Studio Demo" (הקובץ עם הסמל SD).',
          'ב-Windows 11 בוחרים קודם "הצג אפשרויות נוספות". ב-Windows 10 מדלגים על הצעד הזה.',
          'בוחרים "שלח אל", ואז "שולחן העבודה (צור קיצור דרך)".',
          'על שולחן העבודה מופיע סמל חדש. אפשר לשנות לו את השם ל-"Studio Demo".',
        ] },
        { note: 'לא גוררים ולא מעתיקים את הקובץ עצמו לשולחן העבודה, ולא מזיזים את התיקייה. התוכנה צריכה את כל הקבצים שבתיקייה שלה.' },
        { p: 'אם לא זוכרים איפה התיקייה: במסך "הגדרות", בחלק "מיקום הנתונים", השורה "קובץ המידע (ליד התוכנה)" מתחילה בתיקייה של התוכנה.' },
      ],
    },
  ];

  const en = [
    {
      id: 'start', group: 'start', title: 'Getting started: entering the students',
      intro: 'Once, at the start: enter all the students, their groups, and anyone who owed money before the app.',
      blocks: [
        { steps: [
          'On the Students screen, click "Add student".',
          'Fill in her name and phone. A second phone is optional.',
          'Choose the plan and the start date. The start date is the first lesson of the package she is in now: up to 3 weeks back on the 4-lesson plan, up to 11 weeks back on the 12-lesson plan.',
          'Choose her regular classes. Her place in them starts on the start date.',
          'In "Debt from before the app" enter only what she owes for packages before the current one. If nothing, leave it empty.',
          'The app charges the current package by itself, on the start date. If she already paid for it, record the payment on the Payments screen. If not, it shows under debts.',
          'Click "Save and add another" and go on to the next one.',
        ] },
        { p: 'For example: today is Monday 7/12 and she is in the Monday group. Her current package already had lessons on 30/11 and 7/12. The start date is 30/11, and the next charge will be on 28/12, after 4 lessons.' },
        { note: 'Once they are all in: on the Backup screen click "Save list for the line" and upload it in the computer room, so the line knows them.' },
      ],
    },
    {
      id: 'routine', group: 'daily', title: 'A regular routine',
      intro: 'What to do, and when. No need to remember: the app reminds you at the top of the screen.',
      blocks: [
        { h: 'Every day' },
        { list: [
          'The Today screen: who is coming to each class, and what is in the diary.',
          'Every payment you received: "Record payment" on the Payments screen.',
          'A private lesson that was paid: "Mark paid".',
        ] },
        { h: 'Every week' },
        { list: [
          'A backup to the USB drive. After a week, a reminder shows.',
          'If there was a reminder to update the line: save the list for the line and upload it in the computer room.',
        ] },
        { h: 'Every month' },
        { list: [
          'The Debts screen: who owes, and how much you are owed in total.',
          'Check "Lessons not paid" for anything still open.',
        ] },
      ],
    },
    {
      id: 'students', group: 'daily', title: 'New student, trial, leaving and coming back',
      blocks: [
        { h: 'Trial lesson' },
        { p: 'Add a student with the plan "Trial" and the trial date. If she signs up, click "Sign up for a plan". If the plan starts by the end of the week after the trial, the trial price is deducted from her first payment. After 30 days without signing up she moves to "Left" by herself.' },
        { h: 'Changing plan' },
        { p: '"Change plan" applies from the next renewal, and a message shows the date and amount. "Fix" is only for a typing mistake.' },
        { h: 'Leaving' },
        { p: '"Leaving" with a date. The period already started stays to be paid in full, and her places in classes are freed.' },
        { h: 'Coming back' },
        { p: '"Coming back" asks what happened: if she stopped coming and is back now, a new plan starts. If the leaving was entered by mistake, the plan simply continues.' },
        { note: 'A student added by phone (your menu, key 5) should be added to the app too, with the same phone number. Then the line has her name.' },
      ],
    },
    {
      id: 'money', group: 'daily', title: 'Payments and debts',
      intro: 'The app does not collect money. It only records and works out what you are owed.',
      blocks: [
        { list: [
          'A plan is a number of lessons, not a month: 4 lessons or 12 lessons. Even in a month with 5 weeks, the plan is 4 lessons.',
          'Each student is charged on the day she started, and again at her first lesson after her lessons are used up.',
          'On the 4-lesson plan, every three plans in a row cost at most a 12-lesson plan: 200, 200, then 80.',
          'A student who comes twice a week, to two groups, has two separate plans, each charged on its own.',
          'A class of hers that did not take place, because of a holiday, a closed day or a class you cancelled and will not make up, is not counted, so the next charge comes a week later. A special class she took part in counts as one of her lessons. Her card shows "Next charge".',
          'A private lesson: a price, and "Paid on the spot" or "Not paid yet". For one of your students it goes into her debt. Someone from outside shows under "Lessons not paid" until you mark it "Mark paid".',
        ] },
        { note: 'Every box on the Debts screen has a small arrow that opens an explanation of what it includes.' },
      ],
    },
    {
      id: 'cancel', group: 'daily', title: 'Cancelling and moving a class',
      blocks: [
        { h: 'In the app' },
        { steps: [
          'On the Today or Classes screen, click "Cancel" or "Move" next to the class.',
          'When cancelling, choose: "I will not make it up" (the group\'s charge is postponed a week) or "I will make it up together" (the charge is not postponed).',
          'Then update the line. If the students should know right away, you can cancel or move by phone too.',
        ] },
        { h: 'By phone' },
        { p: 'Your menu, key 3 to cancel and key 4 to move. Everyone in the group gets a missed call.' },
        { note: 'A cancel or move by phone does not reach the app. For the charges to be right, do the same in the app too.' },
        { p: 'On the eve of Tisha B\'Av the evening classes are cancelled by themselves. To cancel the morning classes too, use a regular cancel.' },
      ],
    },
    {
      id: 'special', group: 'daily', title: 'Special class and hypopressive',
      intro: 'A one-time class that students sign up for by phone.',
      blocks: [
        { steps: [
          'In the diary click "Add to diary" and choose "Special class" or "Hypopressive".',
          'Fill in the date, time and number of places. For hypopressive, the second meeting too.',
          'Update the line. For the students to get a missed call, send it from your phone: your menu, key 0.',
          'On the phone you hear who signed up; add her in the app with "Add a participant". Only then is she charged.',
        ] },
        { list: [
          'Hypopressive: 350 for both meetings. Your student: it goes into her debt. Someone from outside: shows in Debts until you click "Mark paid".',
          'A special class, for example on Chanukah: whoever took part is charged on time; whoever did not is postponed a week.',
          'Sign-up closes when you close it, when the places run out, or when the class starts.',
          'To remove a participant: remove her in the app, and the line removes her at the next update. You can also do it by phone, in your menu (0, then 3). If she is already in the app, remove her there too, so that her charge is cancelled.',
        ] },
      ],
    },
    {
      id: 'line', group: 'line', title: 'Updating the line in the computer room',
      intro: 'The line knows the students and classes only from the file uploaded to it. When something changed that the line does not know yet, a reminder shows at the top of the screen.',
      blocks: [
        { steps: [
          'Plug in a USB drive, and on the Backup screen click "Save list for the line".',
          'In the computer room, open the upload page (its address is on the Backup screen).',
          'Choose the file on the USB drive, type the password and upload.',
          'When it says the list is on the line, delete the file from the USB drive. It has names and phone numbers.',
        ] },
        { note: 'Cancellations, make-ups and sign-ups the students made by phone stay on the line. An upload never deletes them.' },
      ],
    },
    {
      id: 'phone', group: 'line', title: 'Your menu on the line',
      intro: 'Call from your own phone and type your 4-digit code.',
      blocks: [
        { keys: [
          ['1', 'Who is coming to a class, by name'],
          ['2', 'Free places'],
          ['3', 'Cancel a class, or bring back a class you cancelled by phone'],
          ['4', 'Move a class: day (1 to 6) and a 4-digit time'],
          ['5', 'Add or remove a student in a class, by phone number'],
          ['6', 'Record a message for the students (and send everyone a missed call), hear and delete'],
          ['7', 'Hear the students\' menu as a demo. Nothing is saved'],
          ['8', 'Record the line\'s sentences in your own voice'],
          ['9', 'Requests to talk to you, left on the information line'],
          ['0', 'Classes with sign-up: who signed up, a missed call, closing, removing a participant, and opening a new one'],
        ] },
      ],
    },
    {
      id: 'lineMap', group: 'line', title: 'What the students hear',
      blocks: [
        { h: 'A registered student' },
        { keys: [
          ['1', 'Cancel a class, until 10 minutes after it started'],
          ['2', 'A make-up class: one cancellation gives one make-up, up to a month after the cancelled class. A student who wants her cancelled class back, after booking a make-up for it, first cancels the make-up'],
          ['3', 'Your messages'],
          ['4', 'Sign up for a special class or hypopressive, only while one is open'],
        ] },
        { h: 'A number that is not registered, or a student on a trial' },
        { keys: [
          ['1', 'The class times, without free places or prices'],
          ['2', 'Leave a name. You hear the requests on key 9 of your menu'],
        ] },
        { note: 'When a place frees up in a full class, whoever is on the waiting list gets a missed call, until 10 minutes before the class.' },
      ],
    },
    {
      id: 'backup', group: 'when', title: 'Backup to a USB drive',
      intro: 'The app saves everything by itself, in two places on the computer. The USB backup protects you if the computer itself breaks or is stolen.',
      blocks: [
        { steps: [
          'Plug in a USB drive.',
          'On the Backup screen click "Back up to USB drive" and choose the stick.',
          'The first time, choose a password. It is shown on the Backup screen; without it the backup cannot be opened on another computer.',
        ] },
        { p: '"Restore from backup" is only for when the information in the app was lost or went wrong. Before a restore, a copy of the current state is kept.' },
      ],
    },
    {
      id: 'problem', group: 'when', title: 'Something did not work',
      blocks: [
        { list: [
          'If the message "Something did not work" appeared, the details are already saved. You can go on working.',
          'If it happens again, contact the person who looks after the app.',
          'If she asks: on the Settings screen, under "For maintenance", click "Save the maintenance details" and save to a USB drive.',
          'If the app does not open or the information looks wrong, do not restore by yourself. Contact her first.',
        ] },
      ],
    },
    {
      id: 'shortcut', group: 'when', title: 'A shortcut on the desktop',
      intro: 'If the app\'s icon was deleted from the desktop, you can make it again. The app and the information are not affected.',
      blocks: [
        { steps: [
          'Open File Explorer and go to the app\'s folder. It is usually on drive C, and its name is Studio Demo.',
          'Right-click "Studio Demo" (the file with the SD icon).',
          'On Windows 11, first choose "Show more options". On Windows 10, skip this step.',
          'Choose "Send to", then "Desktop (create shortcut)".',
          'A new icon appears on the desktop. You can rename it to "Studio Demo".',
        ] },
        { note: 'Do not drag or copy the file itself to the desktop, and do not move the folder. The app needs all the files in its folder.' },
        { p: 'If you do not remember where the folder is: on the Settings screen, under "Where the data is", the line "Data file (next to the app)" starts with the app\'s folder.' },
      ],
    },
  ];

  const api = { he, en, GROUPS: ['start', 'daily', 'line', 'when'] };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.helpContent = api;
})(typeof window !== 'undefined' ? window : globalThis);
