// Formatting helpers. Same formats in both languages.
window.fmt = {
  // 'YYYY-MM-DD' or ISO timestamp -> 'DD/MM/YYYY'
  date(value) {
    if (!value) return '';
    const d = new Date(value.length === 10 ? value + 'T12:00:00' : value);
    if (isNaN(d)) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
  },
  // For file names: 'YYYY-MM-DD' -> 'DD-MM-YY' ('/' is not allowed in a Windows file name)
  fileDate(iso) {
    return `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(2, 4)}`;
  },
  // 1200 -> '1,200 ₪'
  money(n) {
    return new Intl.NumberFormat('he-IL', { maximumFractionDigits: 2 }).format(n || 0) + ' ₪';
  },
  // Local date as 'YYYY-MM-DD'
  todayISO() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  },
  // 'יום שלישי, 17 בנובמבר 2026' / 'Tuesday, 17 November 2026'
  longToday(lang) {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'he-IL', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
    }).format(new Date());
  },
  // 0 -> 'יום ראשון' / 'Sunday'
  dayName(day, lang) {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'he-IL', { weekday: 'long' })
      .format(new Date(2026, 0, 4 + day)); // 4/1/2026 is a Sunday
  },
  // '2026-11' -> 'נובמבר 2026' / 'November 2026'
  monthLabel(ym, lang) {
    const [y, m] = ym.split('-').map(Number);
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'he-IL', { month: 'long', year: 'numeric' })
      .format(new Date(y, m - 1, 1));
  },
  // '2026-11' + 1 -> '2026-12', '2026-01' - 1 -> '2025-12'
  shiftMonth(ym, delta) {
    const [y, m] = ym.split('-').map(Number);
    const total = y * 12 + (m - 1) + delta;
    return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
  },
  // A phone number as digits only, Israeli form: '+972 54-123 4567' -> '0541234567'
  phoneDigits(raw) {
    let d = String(raw || '').replace(/\D/g, '');
    if (d.startsWith('972')) d = '0' + d.slice(3);
    return d;
  },
  // Search a student by name, or by phone when only digits are typed (from the first digit;
  // dashes, spaces, + allowed). '+972 54...' finds '054...'.
  matchesSearch(student, query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return true;
    if (/^[\d\s\-+()]+$/.test(q)) {
      let d = q.replace(/\D/g, '');
      if (!d) return true;
      if (q.startsWith('+972') || (d.startsWith('972') && d.length > 5)) d = '0' + d.slice(3);
      return [student.phone, student.phone2].some((p) => p && p.includes(d));
    }
    return student.name.toLowerCase().includes(q);
  },
  // 'HH:MM' on a 24-hour clock
  isTime(value) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ''));
  },
  daysSince(value) {
    if (!value) return Infinity;
    return Math.floor((Date.now() - new Date(value).getTime()) / 864e5);
  },
};
