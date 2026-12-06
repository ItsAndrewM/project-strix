CREATE TABLE games (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL,
  json TEXT NOT NULL,
  gamesheet_game_id INTEGER NULL
);
