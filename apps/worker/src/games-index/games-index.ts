import { Game } from "@strix/contracts"
import { Schema } from "effect"

const GameJson = Schema.fromJsonString(Schema.toCodecJson(Game))
const encodeGame = Schema.encodeSync(GameJson)
const decodeGame = Schema.decodeUnknownSync(GameJson)

export const insertGame = async (db: D1Database, game: Game): Promise<void> => {
  await db
    .prepare("INSERT INTO games (id, created_at, status, json, gamesheet_game_id) VALUES (?, ?, ?, ?, ?)")
    .bind(game.id, game.createdAt, game.status, encodeGame(game), game.gamesheet?.gameId ?? null)
    .run()
}

export const listGames = async (db: D1Database): Promise<ReadonlyArray<Game>> => {
  const { results } = await db.prepare("SELECT json FROM games ORDER BY created_at DESC").all<{ json: string }>()
  return results.map(({ json }) => decodeGame(json))
}

export const updateGame = async (db: D1Database, game: Game): Promise<void> => {
  await db
    .prepare("UPDATE games SET status = ?, json = ? WHERE id = ?")
    .bind(game.status, encodeGame(game), game.id)
    .run()
}

export const gamesByGamesheetIds = async (
  db: D1Database,
  ids: ReadonlyArray<number>,
): Promise<ReadonlyMap<number, Game>> => {
  if (ids.length === 0) return new Map()
  const marks = ids.map(() => "?").join(", ")
  const { results } = await db
    .prepare(`SELECT gamesheet_game_id, json FROM games WHERE gamesheet_game_id IN (${marks}) ORDER BY created_at`)
    .bind(...ids)
    .all<{ gamesheet_game_id: number; json: string }>()
  return new Map(results.map((row) => [row.gamesheet_game_id, decodeGame(row.json)]))
}
