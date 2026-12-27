-- Where each phone call stands.
-- Yemot sends one request per step of a call. The Worker keeps no memory between requests, so
-- the step, the language and the list of classes just read out are kept here, by the call's id.
-- That way "press 2" always means the class that was read as 2, even if another caller changed
-- the list meanwhile. Rows older than a day are deleted when a new call starts.
-- Apply: npx wrangler d1 migrations apply studio-line --remote   (--local for wrangler dev)
CREATE TABLE call_state (
  call_id    TEXT PRIMARY KEY,
  data       TEXT NOT NULL,          -- JSON: { step, q, lang, studentId, offered, last, ... }
  updated_at TEXT NOT NULL
);
