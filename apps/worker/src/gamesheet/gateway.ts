/**
 * The GameSheet Data Gateway client. `gatewayOver` turns any transport (a function from a gateway path to a status
 * and JSON body) into a `Gateway`, so the fixture gateway runs its committed raw JSON through the same decoders and
 * mapping as the real one; only the HTTP fetch differs. A 404 on a game detail is `undefined`; every other failure
 * throws.
 */
import { type Scoresheet, type SheetGoal, type SheetPenalty, type SheetPlayer, type Side } from "@strix/contracts"
import { Schema } from "effect"
import type { Env } from "../env.ts"
import { fixtureTransport } from "./fixture-gateway.ts"

export interface SeasonGameRow {
  readonly gamesheetGameId: number
  readonly scheduledStart: string
  readonly home: string
  readonly away: string
  readonly homeScore: number | null
  readonly awayScore: number | null
}

export interface GameDetail {
  readonly scoresheet: Scoresheet
  readonly surfaceId: string | null
}

export interface Gateway {
  seasonGames(
    seasonId: number,
    offset: number,
  ): Promise<{ readonly games: ReadonlyArray<SeasonGameRow>; readonly nextOffset: number | null }>
  gameDetail(gameId: number): Promise<GameDetail | undefined>
}

export interface GatewayResponse {
  readonly status: number
  readonly body: unknown
}

export type GatewayTransport = (path: string) => Promise<GatewayResponse>

export const SEASON_PAGE = 50

const Scoreboard = Schema.optional(Schema.Array(Schema.Struct({ final: Schema.NullOr(Schema.Int) })))
const SeasonSide = Schema.Struct({ title: Schema.String, scoreboard: Scoreboard })
const SeasonGames = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      game: Schema.Struct({
        id: Schema.Int,
        scheduledStartTime: Schema.String,
        home: SeasonSide,
        visitor: SeasonSide,
      }),
    }),
  ),
})

const LineupPlayer = Schema.Struct({
  id: Schema.Int,
  number: Schema.NullOr(Schema.String),
  firstName: Schema.NullOr(Schema.String),
  lastName: Schema.NullOr(Schema.String),
})
const Lineup = Schema.Struct({ players: Schema.Array(LineupPlayer), goalies: Schema.Array(LineupPlayer) })
const Team = Schema.Struct({ id: Schema.Int, title: Schema.String })
const BoxGoal = Schema.Struct({
  period: Schema.String,
  clockTime: Schema.String,
  scorer: Schema.NullOr(Schema.Int),
  assist1: Schema.NullOr(Schema.Int),
  assist2: Schema.NullOr(Schema.Int),
  ppg: Schema.NullOr(Schema.Boolean),
  shg: Schema.NullOr(Schema.Boolean),
  en: Schema.NullOr(Schema.Boolean),
})
const BoxPenalty = Schema.Struct({
  penalized: Schema.Struct({ id: Schema.NullOr(Schema.String) }),
  penalty: Schema.Struct({
    period: Schema.String,
    clockTime: Schema.String,
    label: Schema.String,
    length: Schema.String,
  }),
})
const bothSides = <S extends Schema.Constraint>(row: S) =>
  Schema.Struct({ home: Schema.Array(row), visitor: Schema.Array(row) })

const GameDetailBody = Schema.Struct({
  data: Schema.Struct({
    game: Schema.Struct({
      id: Schema.Int,
      seasonId: Schema.Int,
      scheduledStartTime: Schema.String,
      periods: Schema.Record(Schema.String, Schema.Int),
      broadcasters: Schema.NullOr(
        Schema.Struct({ livebarn: Schema.optional(Schema.Struct({ surfaceId: Schema.NullOr(Schema.String) })) }),
      ),
    }),
    teams: Schema.Struct({ home: Team, visitor: Team }),
    lineups: Schema.Struct({ home: Lineup, visitor: Lineup }),
    boxScore: Schema.Struct({
      goals: bothSides(BoxGoal),
      penalties: bothSides(BoxPenalty),
    }),
  }),
})

type LineupRow = typeof LineupPlayer.Type
type BoxGoalRow = typeof BoxGoal.Type
type BoxPenaltyRow = typeof BoxPenalty.Type
type SeasonSideRow = typeof SeasonSide.Type

const CLOCK = /^\d{1,3}:[0-5]\d$/
const JERSEY = /^\d{1,2}$/

const periodOf = (raw: string): number | null => {
  if (/^[1-3]$/.test(raw)) return Number.parseInt(raw, 10)
  const overtime = /^ot_(\d+)$/.exec(raw)
  return overtime?.[1] === undefined ? null : 3 + Number.parseInt(overtime[1], 10)
}

const clockRemaining = (clock: string): number => {
  const [minutes = "0", seconds = "0"] = clock.split(":")
  return Number.parseInt(minutes, 10) * 60 + Number.parseInt(seconds, 10)
}

const playerOf = (row: LineupRow): SheetPlayer => ({
  id: row.id,
  number: row.number !== null && JERSEY.test(row.number) ? Number.parseInt(row.number, 10) : null,
  name: `${row.firstName ?? ""} ${row.lastName ?? ""}`.trim(),
})

const teamOf = (team: typeof Team.Type, lineup: typeof Lineup.Type) => ({
  id: team.id,
  title: team.title,
  players: [...lineup.players, ...lineup.goalies].map(playerOf),
})

interface Slot<Row> {
  readonly side: Side
  readonly period: number
  readonly clock: string
  readonly row: Row
}

const inGameOrder = <Row>(
  home: ReadonlyArray<Row>,
  visitor: ReadonlyArray<Row>,
  timing: (row: Row) => { readonly period: string; readonly clockTime: string },
): ReadonlyArray<Slot<Row>> => {
  const slots: Array<Slot<Row>> = []
  const collect = (side: Side, rows: ReadonlyArray<Row>) => {
    for (const row of rows) {
      const { period, clockTime } = timing(row)
      const periodNumber = periodOf(period)
      if (periodNumber !== null && CLOCK.test(clockTime)) {
        slots.push({ side, period: periodNumber, clock: clockTime, row })
      }
    }
  }
  collect("home", home)
  collect("away", visitor)
  return slots.sort(
    (a, b) =>
      a.period - b.period ||
      clockRemaining(b.clock) - clockRemaining(a.clock) ||
      Number(a.side === "away") - Number(b.side === "away"),
  )
}

const goalsOf = (home: ReadonlyArray<BoxGoalRow>, visitor: ReadonlyArray<BoxGoalRow>): ReadonlyArray<SheetGoal> =>
  inGameOrder(home, visitor, (row) => row).map(({ side, period, clock, row }, index) => ({
    key: `g${index + 1}`,
    team: side,
    period,
    clock,
    scorerId: row.scorer,
    assistIds: [row.assist1, row.assist2].filter((id) => id !== null),
    powerPlay: row.ppg === true,
    shortHanded: row.shg === true,
    emptyNet: row.en === true,
  }))

const playerIdOf = (raw: string | null): number | null => {
  if (raw === null) return null
  const id = Number.parseInt(raw, 10)
  return Number.isNaN(id) ? null : id
}

const penaltiesOf = (
  home: ReadonlyArray<BoxPenaltyRow>,
  visitor: ReadonlyArray<BoxPenaltyRow>,
): ReadonlyArray<SheetPenalty> =>
  inGameOrder(home, visitor, (row) => row.penalty).map(({ side, period, clock, row }, index) => ({
    key: `p${index + 1}`,
    team: side,
    period,
    clock,
    playerId: playerIdOf(row.penalized.id),
    label: row.penalty.label,
    minutes: Number.parseInt(row.penalty.length, 10) || 0,
  }))

const periodMinutesOf = (periods: Readonly<Record<string, number>>): ReadonlyArray<number> =>
  Object.entries(periods)
    .flatMap(([key, minutes]) => {
      const period = periodOf(key)
      return period === null ? [] : [{ period, minutes }]
    })
    .sort((a, b) => a.period - b.period)
    .map(({ minutes }) => minutes)

const scoreOf = (side: SeasonSideRow): number | null => side.scoreboard?.[0]?.final ?? null

const detailOf = (body: typeof GameDetailBody.Type, fetchedAt: number): GameDetail => {
  const { game, teams, lineups, boxScore } = body.data
  return {
    scoresheet: {
      gamesheetGameId: game.id,
      seasonId: game.seasonId,
      fetchedAt,
      scheduledStart: game.scheduledStartTime,
      periodMinutes: periodMinutesOf(game.periods),
      home: teamOf(teams.home, lineups.home),
      away: teamOf(teams.visitor, lineups.visitor),
      goals: goalsOf(boxScore.goals.home, boxScore.goals.visitor),
      penalties: penaltiesOf(boxScore.penalties.home, boxScore.penalties.visitor),
    },
    surfaceId: game.broadcasters?.livebarn?.surfaceId ?? null,
  }
}

const decoded = <A>(response: GatewayResponse, path: string, schema: Schema.Codec<A>): A => {
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`data gateway answered ${response.status} for ${path}`)
  }
  return Schema.decodeUnknownSync(schema)(response.body)
}

export const gatewayOver = (transport: GatewayTransport): Gateway => ({
  async seasonGames(seasonId, offset) {
    const path = `/completed-games/v4?filter[seasons]=${seasonId}&filter[limit]=${SEASON_PAGE}&filter[offset]=${offset}`
    const { data } = decoded(await transport(path), path, SeasonGames)
    return {
      games: data.map(({ game }) => ({
        gamesheetGameId: game.id,
        scheduledStart: game.scheduledStartTime,
        home: game.home.title,
        away: game.visitor.title,
        homeScore: scoreOf(game.home),
        awayScore: scoreOf(game.visitor),
      })),
      nextOffset: data.length === SEASON_PAGE ? offset + SEASON_PAGE : null,
    }
  },
  async gameDetail(gameId) {
    const path = `/games/${gameId}/game-detail/v4`
    const response = await transport(path)
    if (response.status === 404) return undefined
    return detailOf(decoded(response, path, GameDetailBody), Date.now())
  },
})

const fetchTransport =
  (env: Env): GatewayTransport =>
  async (path) => {
    if (env.DATA_GATEWAY_URL === undefined || env.DATA_GATEWAY_API_KEY === undefined) {
      throw new Error("the data gateway is not configured")
    }
    const response = await fetch(`${env.DATA_GATEWAY_URL}${path}`, {
      headers: { "X-Gamesheet-Consumer-Apikey": env.DATA_GATEWAY_API_KEY },
    })
    return { status: response.status, body: response.ok ? await response.json() : null }
  }

export const gatewayFor = (env: Env): Gateway =>
  gatewayOver(env.FIXTURES === "1" ? fixtureTransport : fetchTransport(env))
