# Phone line file format

The app saves this JSON file with the button "Save list for the line", and the teacher uploads it to the phone line. It is the only connection between the two.

- Built by [`line-export.js`](../studio-app/src/renderer/line-export.js), tested by [`line-export.test.js`](../studio-app/scripts/tests/line-export.test.js).
- When the format changes, update the code and this page together, and raise `formatVersion`.

## Principles

- **The app calculates, the line only reads.** Holidays, closed days, and cancelled or moved classes are already worked out, so the line needs no Hebrew calendar.
- **An upload replaces** the students, groups and classes. Cancellations, make-up classes and waiting lists made by phone exist only on the line.
- **Not included:** payments, debts, notes, private lessons, subscription prices and the backup password.
- **The file is not encrypted.** It holds names and phone numbers, so it should be deleted from the USB stick after the upload.
- **It is not a backup.** The app recognises it by `kind` and refuses to restore from it.

Dates are `YYYY-MM-DD` and times are `HH:MM`, in Israel time. `createdAt` and `openChangedAt` are in UTC. An end date (`to`) is the first day that is no longer included, and an empty `to` means no end.

## Top level

```json
{
  "kind": "pilates-phone-line-export",
  "formatVersion": 2,
  "createdAt": "2026-11-19T10:00:00.000Z",
  "timeZone": "Asia/Jerusalem",
  "from": "2026-11-19",
  "until": "2027-05-17",
  "sessionMinutes": 45,
  "students": [],
  "classes": [],
  "occurrences": [],
  "closedDays": [],
  "events": [],
  "hypoPrice": 350
}
```

| Field | Meaning |
|---|---|
| `from`, `until` | The dates covered by `occurrences` and `closedDays`, both included: 180 days |
| `sessionMinutes` | Length of a group class |
| `hypoPrice` | Today's price of a hypopressive course (two meetings), in shekels |

Version 2 added `events` and `hypoPrice`.

## `students`

Students on a subscription now or starting later, and trial students whose trial has not run out.

```json
{
  "id": "s_abc123",
  "name": "רחל כהן",
  "phones": ["0500000001", "020000001"],
  "from": "2026-11-19",
  "to": "",
  "trial": false,
  "groups": [
    { "classId": "c3", "from": "2026-11-19", "to": "2026-12-01" },
    { "classId": "c7", "from": "2026-12-01", "to": "" }
  ]
}
```

- `id` stays the same in every upload.
- `phones` has one or two numbers, digits only.
- `from` and `to` are the dates when the student may use the line.
- `groups` are the regular groups from today on. In this example the student changes groups on December 1.

## `classes`

The weekly groups. `day` is 0 for Sunday to 6 for Saturday.

```json
{ "id": "c3", "day": 1, "time": "20:30", "capacity": 7, "from": "2026-01-01", "to": "" }
```

## `occurrences`

Every class that takes place between `from` and `until`, sorted by date and time. A class that is not listed does not take place.

```json
{ "classId": "c3", "date": "2026-11-23", "time": "20:30" }
{ "classId": "c5", "date": "2026-11-25", "time": "19:00", "movedFrom": "2026-11-24" }
```

`movedFrom` is the original date of a moved class. Its students are the ones who were in the group on that date.

## `closedDays`

Days without classes, so the line can say why.

```json
{ "date": "2027-08-11", "reason": "holiday", "key": "tishaBeavEve", "fromTime": "16:00" }
{ "date": "2026-12-28", "reason": "closed", "note": "חופשה" }
```

- `reason` is `holiday` (with the holiday's `key`) or `closed` (a day the teacher closed, with an optional `note`).
- `fromTime` means that only classes from that time on are closed.

## `events`

Classes that students sign up for, whose first meeting is today or later.

```json
{
  "id": "a_k3x9",
  "type": "hypopressive",
  "date": "2026-12-15",
  "time": "19:00",
  "date2": "2026-12-22",
  "time2": "19:00",
  "capacity": 3,
  "open": true,
  "openChangedAt": "2026-12-05T10:12:00.000Z",
  "price": 350,
  "participants": ["s_abc123"],
  "outsiders": 1
}
```

| Field | Meaning |
|---|---|
| `type` | `special` or `hypopressive` |
| `date2`, `time2` | The second meeting, only for `hypopressive`. Empty if not set yet |
| `open` | Whether sign-up is open |
| `openChangedAt` | When the teacher last opened or closed sign-up in the app. May be empty |
| `price` | In shekels. 0 for `special` |
| `participants` | The ids of participants who are in `students` |
| `outsiders` | How many places are taken by people who are not in `students` |
