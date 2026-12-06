CREATE TABLE recordings (
  idx INTEGER PRIMARY KEY,
  duration_ms INTEGER NOT NULL,
  wall_at_zero_ms INTEGER NULL,
  game_id_in_video INTEGER NULL,
  data TEXT NOT NULL
) STRICT;
