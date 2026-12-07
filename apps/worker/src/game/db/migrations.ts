import type { Migration } from "./migrate.ts"
import game from "./migrations/0001-game.sql"
import scoresheets from "./migrations/0002-scoresheets.sql"
import recordings from "./migrations/0003-recordings.sql"
import entries from "./migrations/0004-entries.sql"
import recordingAttempts from "./migrations/0005-recording-attempts.sql"

export const MIGRATIONS: ReadonlyArray<Migration> = [
  { name: "0001-game", sql: game },
  { name: "0002-scoresheets", sql: scoresheets },
  { name: "0003-recordings", sql: recordings },
  { name: "0004-entries", sql: entries },
  { name: "0005-recording-attempts", sql: recordingAttempts },
]
