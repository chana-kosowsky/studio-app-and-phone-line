-- The info line: a number that is not registered, or a student on a
-- trial lesson, hears the class times and can ask the teacher to call back. She leaves her name
-- (a recording); the line keeps her number. The teacher hears the requests in her menu (key 9).
-- The row is written before the recording starts, so a caller who hangs up during it still leaves
-- her number (recorded = 0: no name to play).
CREATE TABLE callbacks (
  num        INTEGER PRIMARY KEY,      -- also the recording's file name: <folder>/c0001
  phone      TEXT NOT NULL,
  name       TEXT NOT NULL DEFAULT '', -- a trial student's name, from the studio's list
  file       TEXT NOT NULL,
  recorded   INTEGER NOT NULL DEFAULT 0,
  lang       TEXT NOT NULL DEFAULT 'he',
  created_at TEXT NOT NULL,
  done_at    TEXT                      -- the teacher marked it handled; NULL = still open
);
CREATE INDEX callbacks_open ON callbacks (done_at, created_at);
