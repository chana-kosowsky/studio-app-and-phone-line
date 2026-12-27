-- The phone line's database (Cloudflare D1, SQLite).
-- Apply: npx wrangler d1 migrations apply studio-line --remote   (--local for wrangler dev)
--
-- Two kinds of tables:
--   FROM THE STUDIO (replaced whole by every upload of the list file, docs/line-file-format.md):
--     students, phones, classes, groups, occurrences, closed_days, upload_meta
--   ONLY ON THE LINE (made by phone; an upload never deletes them):
--     cancellations, bookings, waitlist, admin_changes, uploads_log
-- Dates are 'YYYY-MM-DD', times 'HH:MM', always Israel time. Timestamps are ISO UTC.

-- ---------- from the studio ----------
CREATE TABLE students (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  from_date  TEXT NOT NULL,          -- may use the line from this date
  to_date    TEXT NOT NULL DEFAULT '', -- first day she no longer may ('' = no end)
  trial      INTEGER NOT NULL DEFAULT 0
);

-- Caller ID -> student. A number belongs to one student only (the studio app enforces it).
CREATE TABLE phones (
  phone      TEXT PRIMARY KEY,       -- digits, Israeli form: 05..., 0X...
  student_id TEXT NOT NULL
);

CREATE TABLE classes (
  id         TEXT PRIMARY KEY,
  day        INTEGER NOT NULL,       -- 0 = Sunday ... 6 = Saturday
  time       TEXT NOT NULL,
  capacity   INTEGER NOT NULL,
  from_date  TEXT NOT NULL,
  to_date    TEXT NOT NULL DEFAULT ''
);

-- A student's regular groups, with dates (a change of group can be scheduled).
CREATE TABLE groups (
  student_id TEXT NOT NULL,
  class_id   TEXT NOT NULL,
  from_date  TEXT NOT NULL,
  to_date    TEXT NOT NULL DEFAULT ''
);
CREATE INDEX groups_by_class ON groups (class_id);
CREATE INDEX groups_by_student ON groups (student_id);

-- Every class that takes place, as worked out by the studio app (holidays, closed days,
-- cancelled and moved classes already applied). Not in this table = does not take place.
CREATE TABLE occurrences (
  class_id   TEXT NOT NULL,
  date       TEXT NOT NULL,
  time       TEXT NOT NULL,
  moved_from TEXT NOT NULL DEFAULT '', -- moved here from this date (its regulars come along)
  PRIMARY KEY (class_id, date)
);
CREATE INDEX occurrences_by_date ON occurrences (date, time);

CREATE TABLE closed_days (
  date       TEXT PRIMARY KEY,
  reason     TEXT NOT NULL,          -- 'holiday' | 'closed'
  key        TEXT NOT NULL DEFAULT '', -- which holiday (i18n key of the studio app)
  note       TEXT NOT NULL DEFAULT '',
  from_time  TEXT NOT NULL DEFAULT ''  -- closed only from this time (erev Tisha B'Av)
);

-- The last upload: when the file was made and until when it has classes.
CREATE TABLE upload_meta (
  id          INTEGER PRIMARY KEY CHECK (id = 1),
  created_at  TEXT NOT NULL,         -- when the studio app saved the file
  uploaded_at TEXT NOT NULL,
  until       TEXT NOT NULL,         -- no class information after this date
  session_minutes INTEGER NOT NULL
);

-- ---------- only on the line ----------
-- A student cancelled one class (one of her regular classes or a make-up she booked).
CREATE TABLE cancellations (
  student_id TEXT NOT NULL,
  class_id   TEXT NOT NULL,
  date       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (student_id, class_id, date)
);

-- A make-up class booked by phone. The free-place check and the insert are ONE conditional
-- statement, so two callers can never take the last place together.
CREATE TABLE bookings (
  student_id TEXT NOT NULL,
  class_id   TEXT NOT NULL,
  date       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (student_id, class_id, date)
);
CREATE INDEX bookings_by_class ON bookings (class_id, date);

-- Waiting for a place in a full class; a tzintuk is sent when one frees up.
CREATE TABLE waitlist (
  student_id  TEXT NOT NULL,
  class_id    TEXT NOT NULL,
  date        TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  notified_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (student_id, class_id, date)
);

-- Changes the teacher made by phone (admin menu): cancel or move one date of a class.
-- They apply on top of `occurrences` and survive uploads (until that date has passed).
CREATE TABLE admin_changes (
  class_id   TEXT NOT NULL,
  date       TEXT NOT NULL,          -- the date as in occurrences
  status     TEXT NOT NULL,          -- 'cancelled' | 'moved'
  new_date   TEXT NOT NULL DEFAULT '',
  new_time   TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  PRIMARY KEY (class_id, date)
);

CREATE TABLE uploads_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  uploaded_at TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  students    INTEGER NOT NULL,
  classes     INTEGER NOT NULL,
  occurrences INTEGER NOT NULL
);
