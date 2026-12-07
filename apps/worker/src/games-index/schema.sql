CREATE TABLE games (
  id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  status TEXT NOT NULL,
  json TEXT NOT NULL,
  gamesheet_game_id INTEGER NULL
);
CREATE TABLE sheet_events (
  game_id TEXT NOT NULL,
  key TEXT NOT NULL,
  kind TEXT NOT NULL,
  team TEXT NOT NULL,
  period INTEGER NOT NULL,
  clock TEXT NOT NULL,
  player_id INTEGER NULL,
  assist_ids TEXT NOT NULL,
  on_ice_for TEXT NOT NULL,
  on_ice_against TEXT NOT NULL,
  power_play INTEGER NOT NULL,
  short_handed INTEGER NOT NULL,
  empty_net INTEGER NOT NULL,
  label TEXT NULL,
  minutes INTEGER NULL,
  video_ms INTEGER NULL,
  precision_ms INTEGER NULL,
  clip_index INTEGER NULL,
  placed TEXT NOT NULL,
  PRIMARY KEY (game_id, key)
);
CREATE TABLE sheet_players (
  game_id TEXT NOT NULL,
  team TEXT NOT NULL,
  team_title TEXT NOT NULL,
  player_id INTEGER NOT NULL,
  number INTEGER NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (game_id, player_id)
);
CREATE TABLE questions (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  plan TEXT NOT NULL,
  by TEXT NOT NULL,
  at INTEGER NOT NULL
);
