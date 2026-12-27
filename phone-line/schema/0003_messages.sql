-- The teacher's messages.
-- She records them in her menu; the Worker picks each file's name (/3/0001, /3/0002, ...) and
-- keeps the list here, so playing them never needs the Yemot API key. "Deleting" a message only
-- hides it (hidden_at): the file stays on Yemot's server, nobody hears it, and it can come back.
-- A row is written only after the recording ended properly (a call cut off mid-recording saves
-- nothing, so the list and the files always match).
-- Apply: npx wrangler d1 migrations apply studio-line --remote   (--local for wrangler dev)
CREATE TABLE messages (
  num         INTEGER PRIMARY KEY,   -- 1, 2, 3 ... never reused
  file        TEXT NOT NULL,         -- the path played with f-, e.g. /3/0007
  recorded_at TEXT NOT NULL,         -- ISO time (UTC)
  hidden_at   TEXT                   -- set when the teacher deleted it; NULL = heard by everyone
);
