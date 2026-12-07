/**
 * Scoresheet mode: a game imported from GameSheet keeps the sheet's goals and penalties as immutable snapshots, and the
 * machine's pass-1 sightings of those events are the anchors that place the sheet on the video. The placed scoresheet is
 * computed on every read from the newest snapshot and the stored events, so it never depends on the order answers
 * arrived in.
 */
import { NotFound, type PlacedScoresheet, type Placement, type Scoresheet, ServiceUnavailable } from "@strix/contracts"
import {
  clipIndexAt,
  elapsedInPeriodSec,
  clockSeconds,
  placeFromEntries,
  placeSheet,
  type SheetEvent,
  type SheetMoment,
  type Sighting,
} from "@strix/domain"
import type { Gateway } from "../gamesheet/gateway.ts"
import { logOutage, messageOf } from "../logs.ts"
import type { Publish } from "./publish.ts"
import {
  changeGame,
  isMachineStatus,
  latestScoresheet,
  mergedEventsOf,
  readEntries,
  readGame,
  saveScoresheet,
} from "./store.ts"

export interface ScoresheetDeps {
  readonly sql: SqlStorage
  readonly publish: Publish
}

const sightingsOf = (sql: SqlStorage): ReadonlyArray<Sighting> =>
  mergedEventsOf(sql).flatMap((event) =>
    (event.type === "goal" || event.type === "penalty") && isMachineStatus(event.status)
      ? [
          {
            type: event.type,
            team: event.team,
            videoMs: event.videoMs,
            precisionMs: event.precisionMs,
            confidence: event.confidence,
          },
        ]
      : [],
  )

const momentsOf = (scoresheet: Scoresheet, fallbackMinutes: number): ReadonlyArray<SheetMoment> => {
  const minutesOf = (period: number) => scoresheet.periodMinutes[period - 1] ?? fallbackMinutes
  const secondsBefore = (period: number) =>
    Array.from({ length: period - 1 }, (_, index) => minutesOf(index + 1) * 60).reduce((sum, sec) => sum + sec, 0)
  const moment = (
    type: SheetMoment["type"],
    row: { key: string; team: SheetMoment["team"]; period: number; clock: string },
  ): SheetMoment => {
    const elapsedSec = elapsedInPeriodSec(clockSeconds(row.clock), minutesOf(row.period))
    return {
      key: row.key,
      type,
      team: row.team,
      period: row.period,
      elapsedSec,
      gameElapsedSec: secondsBefore(row.period) + elapsedSec,
    }
  }
  return [
    ...scoresheet.goals.map((goal) => moment("goal", goal)),
    ...scoresheet.penalties.map((penalty) => moment("penalty", penalty)),
  ]
}

const sheetEventsOf = (scoresheet: Scoresheet): ReadonlyArray<SheetEvent> => [
  ...scoresheet.goals.map((goal) => ({
    key: goal.key,
    type: "goal" as const,
    team: goal.team,
    period: goal.period,
    clock: goal.clock,
    playerId: goal.scorerId,
  })),
  ...scoresheet.penalties.map((penalty) => ({
    key: penalty.key,
    type: "penalty" as const,
    team: penalty.team,
    period: penalty.period,
    clock: penalty.clock,
    playerId: penalty.playerId,
  })),
]

const entryPlacements = (sql: SqlStorage, scoresheet: Scoresheet) =>
  placeFromEntries(
    sheetEventsOf(scoresheet),
    readEntries(sql).map(({ side, ...entry }) => ({ ...entry, team: side })),
  )

export const placedScoresheetOf = (sql: SqlStorage): PlacedScoresheet | undefined => {
  const scoresheet = latestScoresheet(sql)
  const game = readGame(sql)
  if (scoresheet === undefined || game === undefined) return undefined
  const placed = placeSheet(momentsOf(scoresheet, game.timing.periodMinutes), sightingsOf(sql))
  const fromEntries = entryPlacements(sql, scoresheet)
  const placements: Record<string, Placement> = {}
  for (const { key, videoMs, precisionMs, placed: how } of placed) {
    const entry = fromEntries.get(key)
    if (entry !== undefined) {
      const entryMs = Math.round(entry.videoMs)
      placements[key] = {
        videoMs: entryMs,
        precisionMs: Math.round(entry.precisionMs),
        clipIndex: clipIndexAt(entryMs),
        placed: "entry",
      }
      continue
    }
    placements[key] = {
      videoMs: videoMs === null ? null : Math.round(videoMs),
      precisionMs: precisionMs === null ? null : Math.round(precisionMs),
      clipIndex: videoMs === null ? null : clipIndexAt(Math.round(videoMs)),
      placed: how,
    }
  }
  return { scoresheet, placements }
}

export const refreshScoresheet = async (deps: ScoresheetDeps, gateway: Gateway): Promise<PlacedScoresheet> => {
  const game = readGame(deps.sql)
  const gameId = game?.gamesheet?.gameId
  if (game === undefined || gameId === undefined) throw new NotFound()
  const detail = await gateway.gameDetail(gameId).catch((cause: unknown) => {
    logOutage("gateway-unavailable", `POST /api/games/${game.id}/scoresheet/refresh`, messageOf(cause))
    throw new ServiceUnavailable()
  })
  if (detail === undefined) throw new NotFound()
  saveScoresheet(deps.sql, detail.scoresheet)
  changeGame(deps.sql, (current) => ({
    ...current,
    gamesheet:
      current.gamesheet === null ? null : { ...current.gamesheet, scheduledStart: detail.scoresheet.scheduledStart },
  }))
  await deps.publish(["events", "game"])
  const placed = placedScoresheetOf(deps.sql)
  if (placed === undefined) throw new NotFound()
  return placed
}
