# Studio App and Phone Line

Two parts that run a small Pilates studio, built for a teacher who works alone:

- **[Studio app](studio-app):** a desktop app for students, classes, subscriptions, payments and debts. The studio computer has **no internet connection**, so everything runs and is saved locally.
- **[Phone line](phone-line):** an automatic line that students call to cancel a class or book another one. Many of them have phones without internet or text messages.

Both work in Hebrew and English.

**JavaScript · Electron · Cloudflare Workers · D1 (SQLite) · Yemot HaMashiach phone API · Node test runner**

![The Today screen, in Hebrew](docs/screenshots/today.png)

> The studio name, students and phone numbers are invented.

## How the parts connect

```mermaid
flowchart LR
    A[Studio app<br>offline] -- list file on a USB stick --> B[Upload page]
    B --> C[Cloudflare Worker]
    C <--> D[(D1 database)]
    E[Student's phone] <--> F[Yemot HaMashiach<br>phone system]
    F <--> C
```

The app is the source of students and classes. Cancellations, make-up classes and waiting lists made by phone are kept on the line. The file between them is described in [docs/line-file-format.md](docs/line-file-format.md).

## Studio app

- **Today and diary:** group classes, private lessons and special classes, with a warning when two overlap.
- **Students:** subscription, regular groups, notes and a full account for each student.
- **Classes:** a weekly timetable with free places. A single class can be cancelled or moved.
- **Payments and debts:** who owes, how much, and which charges make up the amount.
- **Backup:** automatic daily copies, and a password-protected copy to a USB stick.
- **Help:** step-by-step instructions inside the app.

| Debts, in English | Student card | Weekly diary |
|---|---|---|
| ![Debts screen](docs/screenshots/debts-english.png) | ![Student card](docs/screenshots/student-card.png) | ![Weekly diary](docs/screenshots/diary.png) |

### The interesting parts

**Billing by lessons, not by months.** A subscription is a package of 4 or 12 lessons. The next charge comes only after the lessons of the package really took place, so a holiday or a class the teacher cancelled moves it a week later. Price changes and plan changes never rewrite the past. See [`billing.js`](studio-app/src/renderer/billing.js).

**Jewish holidays, offline.** Closed days are worked out from the Hebrew calendar built into JavaScript (`Intl`), including holiday eves and Tisha B'Av when it is postponed. See [`schedule.js`](studio-app/src/renderer/schedule.js).

**Data that survives accidents.** Files are written to a temporary file and then swapped in, so a power cut does not leave half a file. Everything is saved in two places, and if the main file is missing or damaged the app restores it from the other one. See [`storage.js`](studio-app/src/main/storage.js).

**A lost USB stick exposes nothing.** USB backups are encrypted with AES-256-GCM, with a key made from the password by scrypt. See [`backup-crypto.js`](studio-app/src/main/backup-crypto.js).

**A locked-down window.** Context isolation and sandbox are on, Node is off in the page, and the screens reach files only through a small preload API.

## Phone line

**Students** cancel a class, book a make-up class or wait for a place in a full one, sign up for special classes, and hear messages from the teacher. A number that is not registered hears the class times and can ask the teacher to call back.

**The teacher** has a menu of her own, behind a code: who is coming, cancelling or moving a class, adding a student and recording messages.

### A sample call

A student cancels today's class and books another one instead. This is the line's own output, shortened (…):

> **Line:** Hello Rivka Stern. To cancel a class press 1. To book a make up class press 2. …
>
> **Student presses 1**
>
> **Line:** To cancel the class today at 9 15 in the morning press 1. To cancel the class on Sunday January 3 at 9 15 in the morning press 2. …
>
> **Student presses 1, and 1 again to confirm**
>
> **Line:** The class today at 9 15 in the morning is cancelled thank you. … To book a make up class press 2. …
>
> **Student presses 2**
>
> **Line:** … For the class tomorrow at 8 50 in the morning press 3. … To hear the full classes and get a missed call when a place frees up press 9. …
>
> **Student presses 3**
>
> **Line:** You are booked for the class tomorrow at 8 50 in the morning. …

You can [play this call yourself](#try-the-phone-line), without a phone.

### The web pages

Two pages protected by a password: uploading the list, and a log of what happened on the line.

| Uploading the list | The log |
|---|---|
| ![Upload page](docs/screenshots/line-upload.png) | ![Log page](docs/screenshots/line-log.png) |

### The interesting parts

**The last place is never given twice.** Checking for a free place and booking it are one SQL statement, so two callers at the same moment cannot both get it. See [`lessons.js`](phone-line/src/ivr/lessons.js).

**A repeated request changes nothing.** The state of each call is kept in D1, so if the phone system sends a request again it gets the same answer. See [`call.js`](phone-line/src/ivr/call.js).

**A missed call instead of a text message.** When a place frees up, the students waiting for it get a missed call and know to phone the line. See [`notify.js`](phone-line/src/ivr/notify.js).

**Limited guessing.** After 10 wrong passwords an address is refused for 15 minutes, without locking out anyone else. See [`password-guard.js`](phone-line/src/password-guard.js).

## Run the studio app

You need Windows and Node.js 24.

```powershell
cd studio-app
npm ci
npm start
```

The app opens empty. To fill it with 40 invented students, close it and run:

```powershell
node scripts/seed-dev.js 40
npm start
```

In development the data is kept in `studio-app/.dev-data`.

## Try the phone line

No phone and no Cloudflare account are needed. This plays the sample call above on your computer and prints everything the line says:

```powershell
cd phone-line
npm ci
npm run simulate -- 0500000017 2 1 1 1 2 3 --at 2026-12-27T08:00
```

The numbers after the phone number are the keys pressed: English, cancel, the first class, confirm, book a make-up class, the third one offered.

To open the web pages locally:

```powershell
copy .dev.vars.example .dev.vars
npm run db:local
npm run dev
```

Then open http://localhost:8787/upload/ and upload `scripts/sample-list.json` with the password `local-password`. The log is at `/logs/`.

To put it online you need your own Cloudflare and Yemot HaMashiach accounts. The settings are explained in [`wrangler.jsonc`](phone-line/wrangler.jsonc).

## Tests

In `studio-app`:

```powershell
npm test          # 181 tests: billing, schedule, storage, backup and more
npm run test:ui   # 9 click-through scripts, one per screen, in the real app
```

In `phone-line`, `npm test` runs 123 tests that make whole calls against a local database. It takes a few minutes.

In `studio-app`, `npm run build` runs the tests and then creates a folder with the app, which needs no installation.

## Project structure

```
studio-app/
├── src/main/          window, file storage, backup encryption, log
├── src/renderer/      billing, schedule, students' plans, texts in both languages
│   └── screens/       one file per screen
└── scripts/           tests, sample data, build
phone-line/
├── src/ivr/           the calls: student menu, teacher menu, messages, texts
├── src/               list upload, log, password limit
├── public/            the upload page and the log page
├── schema/            database migrations
└── scripts/           tests, call simulator, sample list
docs/                  the phone line file format, screenshots
```
