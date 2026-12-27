// Dates and times on the line: always Israel time (Workers run in UTC), as 'YYYY-MM-DD' / 'HH:MM'.

const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

// A moment -> { date, time, minutes } in Israel.
export function israelNow(now = new Date()) {
  const p = Object.fromEntries(parts.formatToParts(now).map((x) => [x.type, x.value]));
  const time = `${p.hour}:${p.minute}`;
  return { date: `${p.year}-${p.month}-${p.day}`, time, minutes: toMinutes(time) };
}

export function toMinutes(hhmm) {
  return Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
}

export function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function weekday(iso) {
  return new Date(iso + 'T12:00:00Z').getUTCDay(); // 0 = Sunday
}

// Minutes from `now` ({date, minutes}) until a class starts (negative = it started already).
export function minutesUntil(now, date, time) {
  const days = Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(now.date + 'T00:00:00Z')) / 864e5);
  return days * 1440 + toMinutes(time) - now.minutes;
}

const DAYS = {
  he: ['יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שישי', 'שבת'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
};
const MONTHS = {
  he: ['בינואר', 'בפברואר', 'במרץ', 'באפריל', 'במאי', 'ביוני', 'ביולי', 'באוגוסט', 'בספטמבר', 'באוקטובר', 'בנובמבר', 'בדצמבר'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};

// The day, said the way people say it: "today", "tomorrow", or "Monday, November 23".
export function dayText(lang, iso, today) {
  if (iso === today) return lang === 'en' ? 'today' : 'היום';
  if (iso === addDays(today, 1)) return lang === 'en' ? 'tomorrow' : 'מחר';
  const day = Number(iso.slice(8, 10));
  const month = Number(iso.slice(5, 7)) - 1;
  return lang === 'en'
    ? `${DAYS.en[weekday(iso)]} ${MONTHS.en[month]} ${day}`
    : `${DAYS.he[weekday(iso)]} ${day} ${MONTHS.he[month]}`;
}

// A time on a 12-hour clock with morning/evening, without ':' (not safe in Yemot TTS):
// 20:30 -> "8 וחצי בערב" / "8 30 in the evening"; 09:15 -> "9 ורבע בבוקר".
export function timeText(lang, hhmm) {
  const h24 = Number(hhmm.slice(0, 2));
  const m = Number(hhmm.slice(3, 5));
  const h = h24 % 12 || 12;
  if (lang === 'en') {
    const part = h24 < 12 ? 'in the morning' : h24 < 17 ? 'in the afternoon' : 'in the evening';
    return `${h}${m ? ' ' + String(m).padStart(2, '0') : ''} ${part}`;
  }
  const part = h24 < 12 ? 'בבוקר' : h24 < 17 ? 'בצהריים' : 'בערב';
  // Minutes in words, the way people say them: "8 חמישים", "9 שלושים וחמש", "8 וחמש".
  // (Digits after ו, as in "8 ו50 דקות", were read by Yemot's TTS as "8 דקות".)
  const mins = m === 0 ? '' : m === 30 ? ' וחצי' : m === 15 ? ' ורבע' : m < 20 ? ` ו${minuteWords(m)}` : ` ${minuteWords(m)}`;
  return `${h}${mins} ${part}`;
}

const UNITS = ['', 'אחת', 'שתיים', 'שלוש', 'ארבע', 'חמש', 'שש', 'שבע', 'שמונה', 'תשע'];
const TEENS = ['עשר', 'אחת עשרה', 'שתים עשרה', 'שלוש עשרה', 'ארבע עשרה', 'חמש עשרה', 'שש עשרה', 'שבע עשרה', 'שמונה עשרה', 'תשע עשרה'];
const TENS = ['', '', 'עשרים', 'שלושים', 'ארבעים', 'חמישים'];

// 1..59 in Hebrew words (feminine, as minutes are counted).
export function minuteWords(m) {
  if (m < 10) return UNITS[m];
  if (m < 20) return TEENS[m - 10];
  const u = m % 10;
  return u ? `${TENS[Math.floor(m / 10)]} ו${UNITS[u]}` : TENS[m / 10];
}

// "Monday, November 23, at 8:30 in the evening" in the caller's language.
export function classText(lang, iso, time, today) {
  return lang === 'en'
    ? `${dayText(lang, iso, today)} at ${timeText(lang, time)}`
    : `${dayText(lang, iso, today)} בשעה ${timeText(lang, time)}`;
}

// A full date, said aloud: "23 בנובמבר 2027" / "November 23 2027".
export function fullDateText(lang, iso) {
  const day = Number(iso.slice(8, 10));
  const month = Number(iso.slice(5, 7)) - 1;
  const year = iso.slice(0, 4);
  return lang === 'en' ? `${MONTHS.en[month]} ${day} ${year}` : `${day} ${MONTHS.he[month]} ${year}`;
}
