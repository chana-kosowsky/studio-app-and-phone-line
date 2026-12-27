# Studio App and Phone Line

A desktop app that runs a small Pilates studio: students, classes, subscriptions, payments and debts.
It was built for a teacher who works alone, on a studio computer with **no internet connection**, so everything runs and is saved locally.

Hebrew (right to left) and English, switched with one button.

**JavaScript · Electron 44 · HTML and CSS · Node test runner**

![The Today screen, in Hebrew](docs/screenshots/today.png)

> The studio name, students and phone numbers are invented.

## What it does

- **Today and diary:** group classes, private lessons and special classes, with a warning when two overlap.
- **Students:** subscription, regular groups, notes and a full account for each student.
- **Classes:** a weekly timetable with free places. A single class can be cancelled or moved.
- **Payments and debts:** who owes, how much, and which charges make up the amount.
- **Backup:** automatic daily copies, and a password-protected copy to a USB stick.
- **Help:** step-by-step instructions inside the app.

| Debts, in English | Student card | Weekly diary |
|---|---|---|
| ![Debts screen](docs/screenshots/debts-english.png) | ![Student card](docs/screenshots/student-card.png) | ![Weekly diary](docs/screenshots/diary.png) |

## The interesting parts

**Billing by lessons, not by months.** A subscription is a package of 4 or 12 lessons. The next charge comes only after the lessons of the package really took place, so a holiday or a class the teacher cancelled moves it a week later. Price changes and plan changes never rewrite the past. See [`billing.js`](studio-app/src/renderer/billing.js).

**Jewish holidays, offline.** Closed days are worked out from the Hebrew calendar built into JavaScript (`Intl`), including holiday eves and Tisha B'Av when it is postponed. See [`schedule.js`](studio-app/src/renderer/schedule.js).

**Data that survives accidents.** Files are written to a temporary file and then swapped in, so a power cut does not leave half a file. Everything is saved in two places, and if the main file is missing or damaged the app restores it from the other one. See [`storage.js`](studio-app/src/main/storage.js).

**A lost USB stick exposes nothing.** USB backups are encrypted with AES-256-GCM, with a key made from the password by scrypt. See [`backup-crypto.js`](studio-app/src/main/backup-crypto.js).

**A locked-down window.** Context isolation and sandbox are on, Node is off in the page, and the screens reach files only through a small preload API.

## The phone line

Many of the students have phones without internet or text messages, so they cancel and book classes by calling an automatic phone line.
The app saves a file with the students and the coming classes, and the teacher uploads it to the line from another computer.
The file is described in [docs/line-file-format.md](docs/line-file-format.md).

This repository contains the desktop app. The code of the phone line is not here yet.

## Run it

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

## Tests

```powershell
npm test          # 181 tests: billing, schedule, storage, backup and more
npm run test:ui   # 9 click-through scripts, one per screen, in the real app
```

`npm run build` runs the tests and then creates a folder with the app, which needs no installation.

## Project structure

```
studio-app/
├── src/main/          window, file storage, backup encryption, log
├── src/renderer/      billing, schedule, students' plans, texts in both languages
│   └── screens/       one file per screen
└── scripts/           tests, sample data, build
docs/                  the phone line file format, screenshots
```
