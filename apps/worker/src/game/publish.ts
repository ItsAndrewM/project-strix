/**
 * Publishing a change: mirror the game as it now is into the D1 index, then tell the sockets. Index writes run one at a
 * time and each writes the game as stored when it runs, so concurrent changes (six ranges recording clips) cannot land
 * out of order and leave the index behind the game. The index is a listing aid; a failed write is logged and the next
 * change rewrites the whole row. A scoresheet game also has its placed events and lineup players mirrored after its row,
 * on the same terms.
 */
import type { Changed, PlacedScoresheet } from "@strix/contracts"
import { updateGame } from "../games-index/games-index.ts"
import { type IndexedEvent, type IndexedPlayer, replaceSheet } from "../games-index/sheet-index.ts"
import { logIndexFailure, logSheetIndexFailure } from "../logs.ts"
import { placedScoresheetOf } from "./scoresheet.ts"
import type { Broadcast } from "./sockets.ts"
import { readGame } from "./store.ts"

export type Publish = (changed: ReadonlyArray<Changed>) => Promise<void>

const eventsOf = (gameId: string, { scoresheet, placements }: PlacedScoresheet): ReadonlyArray<IndexedEvent> => {
  const placementOf = (key: string) =>
    placements[key] ?? { videoMs: null, precisionMs: null, clipIndex: null, placed: "none" }
  return [
    ...scoresheet.goals.map((goal) => ({
      gameId,
      kind: "goal" as const,
      key: goal.key,
      team: goal.team,
      period: goal.period,
      clock: goal.clock,
      playerId: goal.scorerId,
      assistIds: goal.assistIds,
      onIceFor: goal.onIceFor,
      onIceAgainst: goal.onIceAgainst,
      powerPlay: goal.powerPlay,
      shortHanded: goal.shortHanded,
      emptyNet: goal.emptyNet,
      label: null,
      minutes: null,
      ...placementOf(goal.key),
    })),
    ...scoresheet.penalties.map((penalty) => ({
      gameId,
      kind: "penalty" as const,
      key: penalty.key,
      team: penalty.team,
      period: penalty.period,
      clock: penalty.clock,
      playerId: penalty.playerId,
      assistIds: [],
      onIceFor: [],
      onIceAgainst: [],
      powerPlay: false,
      shortHanded: false,
      emptyNet: false,
      label: penalty.label,
      minutes: penalty.minutes,
      ...placementOf(penalty.key),
    })),
  ]
}

const playersOf = (gameId: string, { scoresheet }: PlacedScoresheet): ReadonlyArray<IndexedPlayer> =>
  (["home", "away"] as const).flatMap((team) =>
    scoresheet[team].players.map((player) => ({
      gameId,
      team,
      teamTitle: scoresheet[team].title,
      playerId: player.id,
      number: player.number,
      name: player.name,
    })),
  )

const mirrorSheet = async (sql: SqlStorage, db: D1Database, gameId: string): Promise<void> => {
  try {
    const placed = placedScoresheetOf(sql)
    if (placed === undefined) return
    await replaceSheet(db, gameId, eventsOf(gameId, placed), playersOf(gameId, placed))
  } catch (cause) {
    logSheetIndexFailure(gameId, cause)
  }
}

const indexLatest = async (sql: SqlStorage, db: D1Database): Promise<void> => {
  const game = readGame(sql)
  if (game === undefined) return
  await updateGame(db, game).catch((cause: unknown) => logIndexFailure(game.id, cause))
  if (game.mode !== "scoresheet") return
  await mirrorSheet(sql, db, game.id)
}

export const publisherFor = (ctx: DurableObjectState, db: D1Database, broadcast: Broadcast): Publish => {
  let indexed = Promise.resolve()
  return async (changed) => {
    indexed = indexed.then(() => indexLatest(ctx.storage.sql, db))
    await indexed
    broadcast(changed)
  }
}
