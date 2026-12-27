// Fills the development data with fake students for testing the screens.
// Usage: node scripts/seed-dev.js [count] [--test]
//   default: studio-app/.dev-data   (what "הפעלה.bat" opens)
//   --test:  studio-app/.test-data  (what automated --shot runs use)
// The data file must exist: open the app once first.
const fs = require('fs');
const path = require('path');
const billing = require('../src/renderer/billing.js');

const count = Number(process.argv.find((a) => /^\d+$/.test(a)) || 40);
const folder = process.argv.includes('--test') ? '.test-data' : '.dev-data';
const first = ['רחל', 'שרה', 'מירב', 'נועה', 'חנה', 'אסתר', 'יעל', 'תמר', 'מיכל', 'דבורה', 'בת-שבע', 'שירה', 'אילנה', 'רבקה', 'לאה', 'Sarah', 'Rivka', 'Dina'];
const last = ['כהן', 'לוי', 'פרידמן', 'גולדברג', 'שפירא', 'רוזן', 'קליין', 'וייס', 'אברהם'];
const lastEn = ['Katz', 'Stern', 'Klein'];

const dir = path.join(__dirname, '..', folder, 'data');
const file = path.join(dir, 'data.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
data.createdAt = '2026-01-01T08:00:00.000Z'; // as if the app has been in use since January
data.settings.lang = 'he';

const iso = (d) => d.toISOString().slice(0, 10);
const fullName = (i) => {
  const name = first[i % first.length];
  const list = /^[A-Z]/.test(name) ? lastEn : last;
  return `${name} ${list[(i * 7 + Math.floor(i / first.length)) % list.length]}`;
};
// Shabbat becomes the day before it: nothing in the sample happens on Shabbat.
const notShabbat = (day) => (new Date(day + 'T12:00:00Z').getUTCDay() === 6 ? iso(new Date(Date.parse(day + 'T12:00:00Z') - 864e5)) : day);
data.students = [];
data.payments = [];
const seats = Object.fromEntries(data.classes.map((c) => [c.id, 0]));

for (let i = 0; i < count; i++) {
  const start = new Date(2026, (i % 10), 1 + (i * 3) % 27);
  const plan = i % 9 === 0 ? 'trial' : i % 3 === 0 ? 'quarterly' : 'monthly';
  const classIds = [];
  if (plan !== 'trial') {
    for (const c of data.classes) {
      if (classIds.length < 1 + (i % 2) && seats[c.id] < 7 && (i + c.day) % 4 === 0) {
        classIds.push(c.id);
        seats[c.id]++;
      }
    }
  }
  // Half of the trials are recent (still within the 30 days); the others ran out long ago.
  const recentTrial = plan === 'trial' && i % 18 === 0;
  // Dates relative to today, so the sample works whatever the computer's clock says.
  const oldTrial = plan === 'trial' && !recentTrial;
  const startIso = recentTrial ? iso(new Date(Date.now() - (8 + i % 10) * 864e5))
    : oldTrial ? iso(new Date(Date.now() - (40 + i % 20) * 864e5)) : iso(start);
  const leaveIso = i % 13 === 5 && startIso < '2026-10-01' ? '2026-10-01' : '';
  const s = {
    id: 's_dev' + i,
    name: fullName(i),
    phone: '0500000' + String(i + 1).padStart(3, '0'), // clearly invented numbers
    phone2: i % 5 === 0 ? '020000' + String(i + 1).padStart(3, '0') : '',
    openingBalance: i % 7 === 0 ? 150 : 0,
    notes: i % 4 === 0 ? 'מעדיפה שיעורי בוקר' : '',
    createdAt: new Date().toISOString(),
    periods: [{ planId: plan, from: startIso, to: leaveIso }],
    enrollments: classIds.map((classId) => ({ classId, from: startIso, to: leaveIso })),
  };
  // A few students with a history: 4 lessons for two months, then the 12-lesson plan.
  if (i % 10 === 4 && plan === 'monthly' && !leaveIso) {
    const switchOn = billing.addMonths(startIso, 2);
    s.periods = [{ planId: 'monthly', from: startIso, to: switchOn }, { planId: 'quarterly', from: switchOn, to: '' }];
  }
  data.students.push(s);

  // Realistic payments: pay each period on its start date, except some students skip the latest ones.
  const methods = ['cash', 'checks', 'transfer', 'cash'];
  if (plan === 'trial') {
    if (i % 2 === 0) data.payments.push({ id: `p_dev${i}_t`, studentId: s.id, amount: 60, date: notShabbat(startIso), method: 'cash', note: '' });
  } else {
    const charges = billing.chargeSchedule(s, data.settings, iso(new Date()));
    const skip = i % 4 === 1 ? 2 : i % 4 === 2 ? 1 : 0;
    charges.slice(0, Math.max(0, charges.length - skip)).forEach((c, k) => {
      data.payments.push({ id: `p_dev${i}_${k}`, studentId: s.id, amount: c.amount, date: notShabbat(c.date), method: methods[(i + k) % 4], note: '' });
    });
  }
}

// A few diary appointments around today
const today = new Date();
// Only Sunday to Thursday: counts past Friday and Shabbat, away from today.
const dayIso = (offset) => {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, 12);
  while (d.getDay() > 4) d.setDate(d.getDate() + (offset < 0 ? -1 : 1));
  return iso(d);
};
data.diary = [
  { id: 'a_dev1', type: 'private', name: 'מיכל אברהם', date: dayIso(0), time: '12:00', notes: '', price: 180, paid: false, studentId: null },
  { id: 'a_dev4', type: 'private', name: 'שירה גולד', date: dayIso(-2), time: '13:00', notes: '', price: 180, paid: false, studentId: null },
  { id: 'a_dev5', type: 'private', name: data.students[0].name, date: dayIso(-1), time: '12:00', notes: '', price: 150, paid: false, studentId: data.students[0].id },
  // Classes with sign-up: hypopressive (one of hers + one from outside, not paid) and a special class
  { id: 'a_dev2', type: 'hypopressive', date: dayIso(-1), time: '18:30', date2: dayIso(6), time2: '18:30', capacity: 3, open: true, notes: '',
    participants: [{ id: 'm_dev1', studentId: data.students[1].id }, { id: 'm_dev2', name: 'דנה לוי', paid: false, paidOn: null }] },
  { id: 'a_dev6', type: 'special', date: dayIso(2), time: '10:00', capacity: 7, open: true, notes: '',
    participants: [2, 3, 4].map((i) => ({ id: 'm_dev' + (i + 1), studentId: data.students[i].id })) },
  { id: 'a_dev3', type: 'private', name: 'Rivka Stern', date: dayIso(3), time: '11:00', notes: '', price: 180, paid: true, paidOn: dayIso(0), studentId: null },
];

// Newest copy wins when the app opens, so mark this one as saved now.
data.savedAt = new Date().toISOString();
fs.writeFileSync(file, JSON.stringify(data, null, 1));
console.log(`Seeded ${count} students into ${file}`);
