-- The teacher's recordings of the line's fixed sentences.
-- She records them by phone (her menu, key 8). A sentence with a row here is played from its file;
-- without one, the line says it in the computer voice. List of sentences: src/ivr/prompts.js.
-- A row is written only after the recording ended properly.
-- Apply: npx wrangler d1 migrations apply studio-line --remote   (--local for wrangler dev)
CREATE TABLE prompts (
  id          TEXT PRIMARY KEY,      -- e.g. he_menu, en_chooseLangKeys (src/ivr/prompts.js)
  file        TEXT NOT NULL,         -- the path played with f-, e.g. /8/he_menu
  recorded_at TEXT NOT NULL
);
