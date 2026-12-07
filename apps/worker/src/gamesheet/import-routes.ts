/**
 * The two Worker routes that read GameSheet: a season's games page, and the import of one game as a `scoresheet`
 * mode game. Gateway failures throw to the router, which answers 503; the surface lookup never fails.
 */
import {
  DEFAULT_THRESHOLDS,
  Game,
  invalidInputFrom,
  NewImport,
  NotFound,
  type Scoresheet,
  type SeasonGame,
  SeasonGamesPage,
  type SheetTeam,
  type Team,
  TIMING_PRESETS,
  type Timing,
} from "@strix/contracts"
import { livebarnLink } from "@strix/domain"
import { Result, Schema } from "effect"
import type { Env } from "../env.ts"
import { errorResponse } from "../error-response.ts"
import { gamesByGamesheetIds, insertGame } from "../games-index/games-index.ts"
import { gatewayFor } from "./gateway.ts"
import { surfacesFor } from "./surfaces.ts"

const NO_STORE = { "cache-control": "no-store" }

const decodeNewImport = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.toCodecJson(NewImport)), {
  errors: "all",
})
const encodeGame = Schema.encodeSync(Schema.toCodecJson(Game))
const encodePage = Schema.encodeSync(Schema.toCodecJson(SeasonGamesPage))

const offsetOf = (request: Request): number => {
  const offset = Number(new URL(request.url).searchParams.get("offset") ?? 0)
  return Number.isSafeInteger(offset) && offset >= 0 ? offset : 0
}

export const seasonGames = async (request: Request, env: Env, seasonId: number): Promise<Response> => {
  const page = await gatewayFor(env).seasonGames(seasonId, offsetOf(request))
  const ids = page.games.map((row) => row.gamesheetGameId)
  const [surfaces, existing] = await Promise.all([surfacesFor(env)(ids), gamesByGamesheetIds(env.DB, ids)])
  const games = page.games.map((row): SeasonGame => {
    const surfaceId = surfaces.kind === "ok" ? (surfaces.ids.get(row.gamesheetGameId) ?? null) : null
    return {
      ...row,
      surfaceId,
      livebarnUrl:
        surfaceId === null || row.scheduledStart === null ? null : livebarnLink(surfaceId, row.scheduledStart),
      strixGameId: existing.get(row.gamesheetGameId)?.id ?? null,
    }
  })
  return Response.json(encodePage({ games, nextOffset: page.nextOffset, surfaces: surfaces.kind }), {
    headers: NO_STORE,
  })
}

const teamOf = (sheet: SheetTeam, jersey: string): Team => ({
  name: sheet.title,
  jersey,
  roster: [...new Set(sheet.players.flatMap(({ number }) => (number === null ? [] : [number])))],
})

const timingOf = (level: NewImport["level"], scoresheet: Scoresheet): Timing => {
  const preset = TIMING_PRESETS[level]
  const minutes = scoresheet.periodMinutes[0]
  return minutes !== undefined && minutes >= 1 && minutes <= 60 ? { ...preset, periodMinutes: minutes } : preset
}

const gameNameOf = ({ away, home, scheduledStart }: Scoresheet): string => {
  const matchup = `${away.title} at ${home.title}`
  return scheduledStart === null ? matchup : `${matchup}, ${scheduledStart.slice(0, "YYYY-MM-DD".length)}`
}

const importedGame = (newImport: NewImport, scoresheet: Scoresheet, surfaceId: string | null): Game => ({
  id: crypto.randomUUID(),
  name: gameNameOf(scoresheet),
  home: teamOf(scoresheet.home, newImport.homeJersey),
  away: teamOf(scoresheet.away, newImport.awayJersey),
  mode: "scoresheet",
  level: newImport.level,
  thresholds: DEFAULT_THRESHOLDS,
  timing: timingOf(newImport.level, scoresheet),
  status: "created",
  failure: null,
  crop: null,
  source: null,
  durationMs: null,
  createdAt: Date.now(),
  counts: { clips: 0, classified: 0, events: 0, drafts: 0, needs: 0 },
  gamesheet: {
    gameId: scoresheet.gamesheetGameId,
    seasonId: scoresheet.seasonId,
    surfaceId,
    scheduledStart: scoresheet.scheduledStart,
  },
  videoGameId: null,
})

const surfaceOf = async (env: Env, gameId: number): Promise<string | null> => {
  const surfaces = await surfacesFor(env)([gameId])
  return surfaces.kind === "ok" ? (surfaces.ids.get(gameId) ?? null) : null
}

const gameJson = (game: Game): Response => Response.json(encodeGame(game), { headers: NO_STORE })

export const importGame = async (request: Request, env: Env): Promise<Response> => {
  const decoded = decodeNewImport(await request.text())
  if (Result.isFailure(decoded)) return errorResponse(invalidInputFrom(decoded.failure.issue))
  const newImport = decoded.success
  const [known] = (await gamesByGamesheetIds(env.DB, [newImport.gamesheetGameId])).values()
  if (known !== undefined) return gameJson(known)
  const detail = await gatewayFor(env).gameDetail(newImport.gamesheetGameId)
  if (detail === undefined) return errorResponse(new NotFound())
  const surfaceId = detail.surfaceId ?? (await surfaceOf(env, newImport.gamesheetGameId))
  const game = importedGame(newImport, detail.scoresheet, surfaceId)
  await env.GAME.getByName(game.id).importGame(game, detail.scoresheet)
  await insertGame(env.DB, game)
  return gameJson(game)
}
