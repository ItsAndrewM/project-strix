import type { Migration } from "./migrate.ts"
import game from "./migrations/0001-game.sql"
import scoresheets from "./migrations/0002-scoresheets.sql"

export const MIGRATIONS: ReadonlyArray<Migration> = [
  { name: "0001-game", sql: game },
  { name: "0002-scoresheets", sql: scoresheets },
]
