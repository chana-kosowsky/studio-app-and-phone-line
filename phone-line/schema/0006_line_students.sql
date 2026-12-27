-- A new student the teacher added by phone (her menu, 5), before she is in the studio app.
-- She is known on the line at once as student 'line-<phone>', with no name, in the class the
-- teacher chose from that date on. Every upload puts her back into students/phones/groups,
-- until the studio's list has her number: then what she did on the line moves to her real id,
-- and this row is removed (upload.js).
CREATE TABLE line_students (
  phone      TEXT PRIMARY KEY,
  class_id   TEXT NOT NULL,
  class_from TEXT NOT NULL,   -- her first date in the class
  added_on   TEXT NOT NULL,   -- may use the line from this date (Israel date)
  created_at TEXT NOT NULL
);
