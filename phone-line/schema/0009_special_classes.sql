-- Classes with sign-up: a special class or hypopressive.
-- Opened in the studio app (comes with every upload) or by the teacher on the phone (her menu, 0).
--
-- events: source 'studio' rows are replaced by every upload; source 'line' rows were opened by
--   phone and stay until an upload brings a class of the same type, date and time (then what was
--   done by phone moves to it, upload.js) or their date has passed.
CREATE TABLE special_classes (
  id         TEXT PRIMARY KEY,
  source     TEXT NOT NULL DEFAULT 'studio', -- 'studio' | 'line'
  type       TEXT NOT NULL,                  -- 'special' | 'hypopressive'
  date       TEXT NOT NULL,
  time       TEXT NOT NULL,
  date2      TEXT NOT NULL DEFAULT '',       -- hypopressive: the second meeting ('' = not set yet)
  time2      TEXT NOT NULL DEFAULT '',
  capacity   INTEGER NOT NULL,
  open       INTEGER NOT NULL DEFAULT 1,     -- sign-up open, as set in the studio app (or when opened by phone)
  price      INTEGER NOT NULL DEFAULT 0,     -- hypopressive, both meetings
  outsiders  INTEGER NOT NULL DEFAULT 0,     -- places taken by someone not on the line (from the studio app)
  created_at TEXT NOT NULL
);
CREATE INDEX special_by_date ON special_classes (date);

-- Who takes part, as in the studio app (replaced by every upload).
CREATE TABLE special_participants (
  event_id   TEXT NOT NULL,
  student_id TEXT NOT NULL,
  PRIMARY KEY (event_id, student_id)
);

-- What students did by phone (an upload never deletes it, while the class exists):
-- 'in' = signed up by phone, 'out' = cancelled by phone (also someone the teacher added),
-- 'removed' = taken out by the teacher by phone (her menu, 0, 3).
CREATE TABLE special_signups (
  event_id   TEXT NOT NULL,
  student_id TEXT NOT NULL,
  status     TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (event_id, student_id)
);

-- Sign-up opened or closed by the teacher by phone. Wins over the studio's `open` until the app
-- opens or closes it after this (the export's openChangedAt, upload.js).
CREATE TABLE special_state (
  event_id   TEXT PRIMARY KEY,
  open       INTEGER NOT NULL,
  changed_at TEXT NOT NULL
);

-- The hypopressive price, for a class opened by phone (from the studio's settings, every upload).
ALTER TABLE upload_meta ADD COLUMN hypo_price INTEGER NOT NULL DEFAULT 350;
