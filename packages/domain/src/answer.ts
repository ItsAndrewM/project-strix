import { clockSeconds } from "./clock.ts"

type PlanEventName = "goals" | "assists" | "points" | "penalties" | "on_ice_for" | "on_ice_against"
type StrengthName = "power_play" | "short_handed" | "empty_net"
type Side = "home" | "away"

export interface PlanLike {
  readonly event: PlanEventName
  readonly playerNumber: number | null
  readonly team: string | null
  readonly lastGames: number | null
  readonly period: number | null
  readonly strength: StrengthName | null
  readonly infraction: string | null
}

export interface EventLike {
  readonly gameId: string
  readonly kind: "goal" | "penalty"
  readonly key: string
  readonly team: Side
  readonly period: number
  readonly clock: string
  readonly playerId: number | null
  readonly assistIds: ReadonlyArray<number>
  readonly onIceFor: ReadonlyArray<number>
  readonly onIceAgainst: ReadonlyArray<number>
  readonly powerPlay: boolean
  readonly shortHanded: boolean
  readonly emptyNet: boolean
  readonly label: string | null
  readonly minutes: number | null
  readonly videoMs: number | null
  readonly precisionMs: number | null
  readonly clipIndex: number | null
  readonly placed: string
}

export interface PlayerLike {
  readonly gameId: string
  readonly team: Side
  readonly teamTitle: string
  readonly playerId: number
  readonly number: number | null
  readonly name: string
}

export interface RowLike {
  readonly gameId: string
  readonly gameName: string
  readonly date: string | null
  readonly period: number
  readonly clock: string
  readonly team: string
  readonly text: string
  readonly videoMs: number | null
  readonly precisionMs: number | null
  readonly clipIndex: number | null
  readonly placed: string
}

export interface AnswerGame {
  readonly id: string
  readonly name: string
  readonly date: string | null
  readonly ready: boolean
  readonly hasVideo: boolean
}

export interface PlanAnswer {
  readonly count: number
  readonly rows: ReadonlyArray<RowLike>
  readonly gamesInScope: number
  readonly notes: ReadonlyArray<string>
}

interface ScopedRow {
  readonly scope: Scope
  readonly row: RowLike
}

interface Scope {
  readonly game: AnswerGame
  readonly lineup: ReadonlyArray<PlayerLike>
  readonly matching: ReadonlyArray<PlayerLike>
}

type RowEvent = "goals" | "assists" | "penalties" | "on_ice_for" | "on_ice_against"

const TEAM_EVENTS: ReadonlyArray<PlanEventName> = ["goals", "penalties"]

const PICK_A_PLAYER = "Pick a player for this question."

const normalize = (text: string): string => text.trim().toLowerCase()

const playerIdOf = (event: EventLike): ReadonlyArray<number> => (event.playerId === null ? [] : [event.playerId])

const KINDS = {
  goals: "goal",
  assists: "goal",
  penalties: "penalty",
  on_ice_for: "goal",
  on_ice_against: "goal",
} as const satisfies Record<RowEvent, "goal" | "penalty">

const ACTORS = {
  goals: playerIdOf,
  penalties: playerIdOf,
  assists: (event) => event.assistIds,
  on_ice_for: (event) => event.onIceFor,
  on_ice_against: (event) => event.onIceAgainst,
} satisfies Record<RowEvent, (event: EventLike) => ReadonlyArray<number>>

const STRENGTH_FLAGS = { power_play: "powerPlay", short_handed: "shortHanded", empty_net: "emptyNet" } as const

const dateKey = (game: AnswerGame): string => game.date ?? ""

const byDateDescending = (a: AnswerGame, b: AnswerGame): number => dateKey(b).localeCompare(dateKey(a))

const playersByGame = (players: ReadonlyArray<PlayerLike>): Map<string, ReadonlyArray<PlayerLike>> => {
  const grouped = new Map<string, Array<PlayerLike>>()
  for (const player of players) {
    grouped.set(player.gameId, [...(grouped.get(player.gameId) ?? []), player])
  }
  return grouped
}

const matchesPlan = (plan: PlanLike, player: PlayerLike): boolean =>
  (plan.playerNumber === null || player.number === plan.playerNumber) &&
  (plan.team === null || normalize(player.teamTitle) === normalize(plan.team))

const scopesOf = (
  plan: PlanLike,
  games: ReadonlyArray<AnswerGame>,
  players: ReadonlyArray<PlayerLike>,
): ReadonlyArray<Scope> => {
  const grouped = playersByGame(players)
  const eligible = games.toSorted(byDateDescending).flatMap((game) => {
    const lineup = grouped.get(game.id) ?? []
    return lineup.length === 0 ? [] : [{ game, lineup, matching: lineup.filter((player) => matchesPlan(plan, player)) }]
  })
  return plan.lastGames === null
    ? eligible
    : eligible.filter((scope) => scope.matching.length > 0).slice(0, plan.lastGames)
}

const passesFilters = (plan: PlanLike, event: EventLike): boolean => {
  const periodOk = plan.period === null || (plan.period === 4 ? event.period >= 4 : event.period === plan.period)
  const detailOk =
    event.kind === "goal"
      ? plan.strength === null || event[STRENGTH_FLAGS[plan.strength]]
      : plan.infraction === null || event.label?.toLowerCase() === plan.infraction.toLowerCase()
  return periodOk && detailOk
}

const belongsToPlan = (plan: PlanLike, scope: Scope, kind: RowEvent, event: EventLike): boolean => {
  if (event.kind !== KINDS[kind]) return false
  if (plan.playerNumber !== null) {
    const ids = new Set(scope.matching.map((player) => player.playerId))
    return ACTORS[kind](event).some((id) => ids.has(id))
  }
  return plan.team === null || scope.matching.some((player) => player.team === event.team)
}

const chronological = (a: EventLike, b: EventLike): number =>
  a.period - b.period || clockSeconds(b.clock) - clockSeconds(a.clock)

const jerseys = (lineup: ReadonlyArray<PlayerLike>): Map<number | null, number> =>
  new Map(lineup.flatMap((player) => (player.number === null ? [] : [[player.playerId, player.number] as const])))

const jerseyText = (numbers: Map<number | null, number>, id: number | null): string => {
  const number = numbers.get(id)
  return number === undefined ? "Unknown player" : `#${number}`
}

const goalText = (event: EventLike, numbers: Map<number | null, number>): string => {
  const assists = event.assistIds.map((id) => jerseyText(numbers, id))
  const from = assists.length === 0 ? "" : ` from ${assists.join(", ")}`
  const flags = [event.powerPlay ? " (PP)" : "", event.shortHanded ? " (SH)" : "", event.emptyNet ? " (EN)" : ""].join(
    "",
  )
  return `${jerseyText(numbers, event.playerId)}${from}${flags}`
}

const penaltyText = (event: EventLike, numbers: Map<number | null, number>): string => {
  const label = event.label === null ? "" : `, ${event.label}`
  const minutes = event.minutes === null ? "" : `, ${event.minutes} min`
  return `${jerseyText(numbers, event.playerId)}${label}${minutes}`
}

const sideTitle = (lineup: ReadonlyArray<PlayerLike>, side: Side): string => {
  const [title = ""] = lineup.filter((player) => player.team === side).map((player) => player.teamTitle)
  return title
}

const rowOf = (scope: Scope, event: EventLike): RowLike => {
  const numbers = jerseys(scope.lineup)
  return {
    gameId: scope.game.id,
    gameName: scope.game.name,
    date: scope.game.date,
    period: event.period,
    clock: event.clock,
    team: sideTitle(scope.lineup, event.team),
    text: event.kind === "goal" ? goalText(event, numbers) : penaltyText(event, numbers),
    videoMs: event.videoMs,
    precisionMs: event.precisionMs,
    clipIndex: event.clipIndex,
    placed: event.placed,
  }
}

const rowsFor = (
  plan: PlanLike,
  kinds: ReadonlyArray<RowEvent>,
  scopes: ReadonlyArray<Scope>,
  events: ReadonlyArray<EventLike>,
): ReadonlyArray<ScopedRow> =>
  scopes.flatMap((scope) =>
    kinds
      .flatMap((kind) =>
        events.filter(
          (event) =>
            event.gameId === scope.game.id && belongsToPlan(plan, scope, kind, event) && passesFilters(plan, event),
        ),
      )
      .toSorted(chronological)
      .map((event) => ({ scope, row: rowOf(scope, event) })),
  )

const rowKinds = (event: PlanEventName): ReadonlyArray<RowEvent> =>
  event === "points" ? ["goals", "assists"] : [event]

const needsPlayer = (plan: PlanLike): boolean => plan.playerNumber === null && !TEAM_EVENTS.includes(plan.event)

const planNotes = (plan: PlanLike, scopes: ReadonlyArray<Scope>): ReadonlyArray<string> => {
  const titles = new Set(scopes.flatMap((scope) => scope.matching.map((player) => normalize(player.teamTitle))))
  const twoTeams =
    plan.playerNumber !== null && plan.team === null && titles.size > 1
      ? [`#${plan.playerNumber} is worn on ${titles.size} teams. Pick a team.`]
      : []
  return [...twoTeams, ...(needsPlayer(plan) ? [PICK_A_PLAYER] : [])]
}

const gameNote = ({ game }: Scope): ReadonlyArray<string> => {
  if (!game.hasVideo) return [`${game.name}: no video yet`]
  return game.ready ? [] : [`${game.name}: still processing`]
}

const gameNotes = (scoped: ReadonlyArray<ScopedRow>): ReadonlyArray<string> => {
  const seen = new Set<string>()
  const notes: Array<string> = []
  for (const { scope } of scoped) {
    if (seen.has(scope.game.id)) continue
    seen.add(scope.game.id)
    notes.push(...gameNote(scope))
  }
  return notes
}

export const answerPlan = (
  plan: PlanLike,
  games: ReadonlyArray<AnswerGame>,
  events: ReadonlyArray<EventLike>,
  players: ReadonlyArray<PlayerLike>,
): PlanAnswer => {
  const scopes = scopesOf(plan, games, players)
  const scoped = needsPlayer(plan) ? [] : rowsFor(plan, rowKinds(plan.event), scopes, events)
  const rows = scoped.map(({ row }) => row)
  return {
    count: rows.length,
    rows,
    gamesInScope: scopes.length,
    notes: [...planNotes(plan, scopes), ...gameNotes(scoped)],
  }
}
