-- "Who is coming" on the /logs/ page: every class and who the line had in it.
-- An upload replaces `occurrences`, `groups` and `students`, so the classes that have already passed
-- would be lost. Just before an upload replaces them, the list of every class that has passed is
-- kept here, with names (src/rosters.js). A class saved once is not saved again: the first list
-- is what the line knew then. Kept for a year, like the event log.
-- New table only: nothing that exists changes.
-- Apply: npx wrangler d1 migrations apply studio-line --remote   (--local for wrangler dev)
CREATE TABLE class_rosters (
  class_id   TEXT NOT NULL,
  date       TEXT NOT NULL,              -- the date as in occurrences (the key)
  on_date    TEXT NOT NULL,              -- the date it took place (moved: the new date)
  time       TEXT NOT NULL,
  moved_from TEXT NOT NULL DEFAULT '',
  capacity   INTEGER NOT NULL,
  people     TEXT NOT NULL DEFAULT '[]', -- JSON: [{ name, phone, status }] (src/rosters.js)
  saved_at   TEXT NOT NULL,              -- ISO time (UTC) of the upload
  PRIMARY KEY (class_id, date)
);
CREATE INDEX class_rosters_on_date ON class_rosters (on_date);
