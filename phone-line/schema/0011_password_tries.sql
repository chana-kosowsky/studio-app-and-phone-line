-- Wrong passwords on the upload page and the log page, counted per internet address
-- (src/password-guard.js). Rows are deleted after 15 minutes, or at the right password.
-- New table only: nothing that exists changes.
-- Apply before deploy: npx wrangler d1 migrations apply studio-line --remote
CREATE TABLE password_tries (
  who   TEXT PRIMARY KEY,   -- the address (IPv6: its /64 network)
  n     INTEGER NOT NULL,
  since TEXT NOT NULL       -- ISO time (UTC) of the first try
);
