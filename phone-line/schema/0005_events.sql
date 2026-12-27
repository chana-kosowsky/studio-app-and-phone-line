-- The line's event log: what happened on the line, for maintenance.
-- Kept for a year (KEEP_DAYS in src/log.js); older rows are removed at the start of each call.
-- Seen on the password-protected page /logs/ (same password as the upload page).
-- The step-by-step detail of every call (each key pressed) goes only to Cloudflare's Workers
-- Logs, which keep 3 days.
-- Apply: npx wrangler d1 migrations apply studio-line --remote   (--local for wrangler dev)
CREATE TABLE events (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      TEXT NOT NULL,              -- ISO time (UTC)
  kind    TEXT NOT NULL,              -- cancel, makeup, admin_move, tzintuk, error ... (src/log.js)
  level   TEXT NOT NULL DEFAULT 'info', -- info | warn | error
  call_id TEXT NOT NULL DEFAULT '',   -- the Yemot call (ApiCallId): all events of one call
  phone   TEXT NOT NULL DEFAULT '',   -- who called (or '' for an upload)
  name    TEXT NOT NULL DEFAULT '',   -- her name then (names change; the log keeps what it was)
  detail  TEXT NOT NULL DEFAULT '{}'  -- JSON: the class, the numbers, the error ...
);
CREATE INDEX events_at ON events (at);
CREATE INDEX events_kind ON events (kind, at);
CREATE INDEX events_phone ON events (phone, at);
