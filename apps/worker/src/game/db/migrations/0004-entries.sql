CREATE TABLE entries (
  id INTEGER PRIMARY KEY,
  recording_idx INTEGER NOT NULL,
  video_ms INTEGER NOT NULL,
  type TEXT NOT NULL,
  side TEXT NOT NULL,
  period INTEGER NOT NULL,
  clock TEXT NOT NULL,
  player_id INTEGER NULL
) STRICT;
