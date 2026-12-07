/**
 * The GameSheet Data Gateway client. `gatewayOver` turns any transport (a function from a gateway path to a status
 * and JSON body) into a `Gateway`, so the fixture gateway runs its committed raw JSON through the same decoders and
 * mapping as the real one; only the HTTP fetch differs. A 404 on a game detail, or the gateway's error envelope
 * (`data: null`), is `undefined`; every other failure throws. The schemas accept every field the real gateway is known
 * to omit or null, and the mapping turns those into explicit nulls rather than guesses.
 */
import {
  Clock,
  type Scoresheet,
  type SheetGoal,
  type SheetPenalty,
  type SheetPlayer,
  type Side,
} from "@strix/contracts"
import { clockSeconds } from "@strix/domain"
import { Option, Schema } from "effect"
import type { Env } from "../env.ts"
import { fixtureTransport } from "./fixture-gateway.ts"

export interface SeasonGameRow {
  readonly gamesheetGameId: number
  readonly scheduledStart: string | null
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

const Start = {
  scheduledStartTime: Schema.NullOr(Schema.String),
  startTime: Schema.optional(Schema.NullOr(Schema.String)),
}
const Scoreboard = Schema.optional(Schema.Array(Schema.Record(Schema.String, Schema.NullOr(Schema.Int))))
const SeasonSide = Schema.Struct({ title: Schema.String, scoreboard: Scoreboard })
const SeasonGames = Schema.Struct({
  data: Schema.Array(
    Schema.Struct({
      game: Schema.Struct({
        id: Schema.Int,
        ...Start,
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
  position: Schema.optional(Schema.NullOr(Schema.String)),
})
const Lineup = Schema.Struct({ players: Schema.Array(LineupPlayer), goalies: Schema.Array(LineupPlayer) })
const Team = Schema.Struct({ id: Schema.Int, title: Schema.String })
const onIceId = Schema.Union([Schema.Int, Schema.String])
const onIceElement = Schema.Union([
  onIceId,
  Schema.Struct({
    id: Schema.optional(Schema.NullOr(Schema.Unknown)),
    playerId: Schema.optional(Schema.NullOr(Schema.Unknown)),
  }),
])
const decodeOnIceList = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown))
const decodeOnIceId = Schema.decodeUnknownOption(onIceId)
const decodeOnIceElement = Schema.decodeUnknownOption(onIceElement)

const BoxGoal = Schema.Struct({
  period: Schema.String,
  clockTime: Schema.String,
  scorer: Schema.NullOr(Schema.Int),
  assist1: Schema.optional(Schema.NullOr(Schema.Int)),
  assist2: Schema.optional(Schema.NullOr(Schema.Int)),
  ppg: Schema.optional(Schema.NullOr(Schema.Boolean)),
  shg: Schema.optional(Schema.NullOr(Schema.Boolean)),
  en: Schema.optional(Schema.NullOr(Schema.Boolean)),
  plus: Schema.optional(Schema.Unknown),
  minus: Schema.optional(Schema.Unknown),
})
const BoxPenalty = Schema.Struct({
  penalized: Schema.optional(
    Schema.NullOr(Schema.Struct({ id: Schema.optional(Schema.NullOr(Schema.Union([Schema.Int, Schema.String]))) })),
  ),
  penalty: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        period: Schema.String,
        clockTime: Schema.String,
        label: Schema.optional(Schema.NullOr(Schema.String)),
        length: Schema.optional(Schema.NullOr(Schema.String)),
      }),
    ),
  ),
})
const bothSides = <S extends Schema.Constraint>(row: S) =>
  Schema.Struct({ home: Schema.Array(row), visitor: Schema.Array(row) })

const GameDetailData = Schema.Struct({
  game: Schema.Struct({
    id: Schema.Int,
    seasonId: Schema.Int,
    ...Start,
    periods: Schema.NullOr(Schema.Record(Schema.String, Schema.Int)),
    broadcasters: Schema.optional(
      Schema.NullOr(
        Schema.Struct({
          livebarn: Schema.optional(
            Schema.NullOr(Schema.Struct({ surfaceId: Schema.optional(Schema.NullOr(Schema.String)) })),
          ),
        }),
      ),
    ),
  }),
  teams: Schema.Struct({ home: Team, visitor: Team }),
  lineups: Schema.Struct({ home: Lineup, visitor: Lineup }),
  boxScore: Schema.Struct({
    goals: bothSides(BoxGoal),
    penalties: bothSides(BoxPenalty),
  }),
})
const GameDetailBody = Schema.Struct({ data: Schema.NullOr(GameDetailData) })

type LineupRow = typeof LineupPlayer.Type
type BoxGoalRow = typeof BoxGoal.Type
type BoxPenaltyRow = typeof BoxPenalty.Type
type SeasonSideRow = typeof SeasonSide.Type
type TimedPenalty = BoxPenaltyRow & { readonly penalty: NonNullable<BoxPenaltyRow["penalty"]> }

const isClock = Schema.is(Clock)
const JERSEY = /^\d{1,2}$/
const DIGITS = /^\d+$/
const POSITIVE_INT = /^[1-9]\d*$/

const periodOf = (raw: string): number | null => {
  if (POSITIVE_INT.test(raw)) return Number.parseInt(raw, 10)
  const overtime = /^ot_(\d+)$/.exec(raw)
  return overtime?.[1] === undefined ? null : 3 + Number.parseInt(overtime[1], 10)
}

const positionOf = (raw: string | null | undefined): string | null => {
  const trimmed = raw?.trim() ?? ""
  return trimmed === "" ? null : trimmed
}

const playerOf =
  (fallbackPosition: string | null) =>
  (row: LineupRow): SheetPlayer => ({
    id: row.id,
    number: row.number !== null && JERSEY.test(row.number) ? Number.parseInt(row.number, 10) : null,
    name: `${row.firstName ?? ""} ${row.lastName ?? ""}`.trim(),
    position: fallbackPosition ?? positionOf(row.position),
  })

const teamOf = (team: typeof Team.Type, lineup: typeof Lineup.Type) => ({
  id: team.id,
  title: team.title,
  players: [...lineup.players.map(playerOf(null)), ...lineup.goalies.map(playerOf("goalie"))],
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
      if (periodNumber !== null && isClock(clockTime)) {
        slots.push({ side, period: periodNumber, clock: clockTime, row })
      }
    }
  }
  collect("home", home)
  collect("away", visitor)
  return slots.sort(
    (a, b) =>
      a.period - b.period ||
      clockSeconds(b.clock) - clockSeconds(a.clock) ||
      Number(a.side === "away") - Number(b.side === "away"),
  )
}

const wholeNumberOf = (raw: string | null | undefined): number | null => {
  const trimmed = raw?.trim() ?? ""
  return DIGITS.test(trimmed) ? Number.parseInt(trimmed, 10) : null
}

const playerIdOf = (raw: number | string | null | undefined): number | null =>
  raw === null || raw === undefined ? null : wholeNumberOf(String(raw))

const isInt = Schema.is(Schema.Int)
const isText = Schema.is(Schema.String)

const idOf = (raw: typeof onIceId.Type): number | null => (isInt(raw) ? raw : wholeNumberOf(raw))

const onIceIdOf = (element: typeof onIceElement.Type): number | null => {
  if (isInt(element) || isText(element)) return idOf(element)
  for (const candidate of [element.id, element.playerId]) {
    const nested = decodeOnIceId(candidate)
    const id = Option.isSome(nested) ? idOf(nested.value) : null
    if (id !== null) return id
  }
  return null
}

const onIceOf = (raw: BoxGoalRow["plus"]): ReadonlyArray<number> => {
  const list = decodeOnIceList(raw)
  if (Option.isNone(list)) return []
  return list.value.flatMap((element) => {
    const parsed = decodeOnIceElement(element)
    const id = Option.isSome(parsed) ? onIceIdOf(parsed.value) : null
    return id === null ? [] : [id]
  })
}

const goalsOf = (home: ReadonlyArray<BoxGoalRow>, visitor: ReadonlyArray<BoxGoalRow>): ReadonlyArray<SheetGoal> =>
  inGameOrder(home, visitor, (row) => row).map(({ side, period, clock, row }, index) => ({
    key: `g${index + 1}`,
    team: side,
    period,
    clock,
    scorerId: row.scorer,
    assistIds: [row.assist1, row.assist2].filter((id) => id !== null && id !== undefined),
    powerPlay: row.ppg === true,
    shortHanded: row.shg === true,
    emptyNet: row.en === true,
    onIceFor: onIceOf(row.plus),
    onIceAgainst: onIceOf(row.minus),
  }))

const labelOf = (raw: string | null | undefined): string | null => {
  const trimmed = raw?.trim() ?? ""
  return trimmed === "" ? null : trimmed
}

const hasPenalty = (row: BoxPenaltyRow): row is TimedPenalty => row.penalty !== null && row.penalty !== undefined

const penaltiesOf = (
  home: ReadonlyArray<BoxPenaltyRow>,
  visitor: ReadonlyArray<BoxPenaltyRow>,
): ReadonlyArray<SheetPenalty> =>
  inGameOrder(home.filter(hasPenalty), visitor.filter(hasPenalty), (row) => row.penalty).map(
    ({ side, period, clock, row }, index) => ({
      key: `p${index + 1}`,
      team: side,
      period,
      clock,
      playerId: playerIdOf(row.penalized?.id),
      label: labelOf(row.penalty.label),
      minutes: wholeNumberOf(row.penalty.length),
    }),
  )

const periodMinutesOf = (periods: Readonly<Record<string, number>> | null): ReadonlyArray<number> =>
  Object.entries(periods ?? {})
    .flatMap(([key, minutes]) => {
      const period = periodOf(key)
      return period === null ? [] : [{ period, minutes }]
    })
    .sort((a, b) => a.period - b.period)
    .map(({ minutes }) => minutes)

const scoreOf = (side: SeasonSideRow): number | null =>
  side.scoreboard?.find((entry) => Object.hasOwn(entry, "final"))?.["final"] ?? null

const startOf = (game: {
  readonly scheduledStartTime: string | null
  readonly startTime?: string | null | undefined
}): string | null => game.scheduledStartTime ?? game.startTime ?? null

const surfaceIdOf = (raw: string | null | undefined): string | null => {
  const trimmed = raw?.trim() ?? ""
  return POSITIVE_INT.test(trimmed) ? trimmed : null
}

const detailOf = (data: typeof GameDetailData.Type, fetchedAt: number): GameDetail => {
  const { game, teams, lineups, boxScore } = data
  return {
    scoresheet: {
      gamesheetGameId: game.id,
      seasonId: game.seasonId,
      fetchedAt,
      scheduledStart: startOf(game),
      periodMinutes: periodMinutesOf(game.periods),
      home: teamOf(teams.home, lineups.home),
      away: teamOf(teams.visitor, lineups.visitor),
      goals: goalsOf(boxScore.goals.home, boxScore.goals.visitor),
      penalties: penaltiesOf(boxScore.penalties.home, boxScore.penalties.visitor),
    },
    surfaceId: surfaceIdOf(game.broadcasters?.livebarn?.surfaceId),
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
        scheduledStart: startOf(game),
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
    const { data } = decoded(response, path, GameDetailBody)
    return data === null ? undefined : detailOf(data, Date.now())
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
