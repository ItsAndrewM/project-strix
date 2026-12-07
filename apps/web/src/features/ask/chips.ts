import { type Plan, PlanEvent, type PlanOptions, Strength } from "@strix/contracts"

export type ChipKey = "event" | "player" | "team" | "games" | "period" | "strength" | "infraction"

export interface Choice {
  readonly value: string
  readonly label: string
}

export interface Chip {
  readonly key: ChipKey
  readonly label: string
  readonly value: string
  readonly choices: ReadonlyArray<Choice>
  readonly apply: (value: string) => Plan
}

const ANY = ""
const MAX_LAST_GAMES = 10
const OVERTIME = 4

const EVENT_LABELS = {
  goals: "Goals",
  assists: "Assists",
  points: "Points",
  penalties: "Penalties",
  on_ice_for: "On ice for a goal",
  on_ice_against: "On ice for a goal against",
} as const satisfies Record<PlanEvent, string>

const STRENGTH_LABELS = {
  power_play: "Power play",
  short_handed: "Short-handed",
  empty_net: "Empty net",
} as const satisfies Record<Strength, string>

const choice = (value: string, label = value): Choice => ({ value, label })

const withCurrent = (choices: ReadonlyArray<Choice>, current: string, labelOf = (value: string) => value) =>
  choices.some(({ value }) => value === current) ? choices : [...choices, choice(current, labelOf(current))]

const periodName = (value: string) => (Number(value) >= OVERTIME ? "OT" : value)

const text = (value: string | number | null) => (value === null ? ANY : String(value))

const orNull = (value: string) => (value === ANY ? null : value)

const lastGames = Array.from({ length: MAX_LAST_GAMES }, (_, index) => choice(String(index + 1), `Last ${index + 1}`))

const periods = [choice("1"), choice("2"), choice("3"), choice(String(OVERTIME), "OT")]

export const chipsFor = (plan: Plan, options: PlanOptions): ReadonlyArray<Chip> => [
  {
    key: "event",
    label: "Event",
    value: plan.event,
    choices: PlanEvent.literals.map((event) => choice(event, EVENT_LABELS[event])),
    apply: (value) => ({ ...plan, event: PlanEvent.literals.find((event) => event === value) ?? plan.event }),
  },
  {
    key: "player",
    label: "Player",
    value: text(plan.playerNumber),
    choices: withCurrent(
      [choice(ANY, "Any player"), ...options.numbers.map((number) => choice(String(number), `#${number}`))],
      text(plan.playerNumber),
    ),
    apply: (value) => ({ ...plan, playerNumber: value === ANY ? null : Number(value) }),
  },
  {
    key: "team",
    label: "Team",
    value: text(plan.team),
    choices: withCurrent([choice(ANY, "Any team"), ...options.teams.map((team) => choice(team))], text(plan.team)),
    apply: (value) => ({ ...plan, team: orNull(value) }),
  },
  {
    key: "games",
    label: "Games",
    value: text(plan.lastGames),
    choices: withCurrent([choice(ANY, "All games"), ...lastGames], text(plan.lastGames)),
    apply: (value) => ({ ...plan, lastGames: value === ANY ? null : Number(value) }),
  },
  {
    key: "period",
    label: "Period",
    value: text(plan.period),
    choices: withCurrent([choice(ANY, "Any period"), ...periods], text(plan.period), periodName),
    apply: (value) => ({ ...plan, period: value === ANY ? null : Number(value) }),
  },
  {
    key: "strength",
    label: "Strength",
    value: text(plan.strength),
    choices: [choice(ANY, "Any strength"), ...Strength.literals.map((kind) => choice(kind, STRENGTH_LABELS[kind]))],
    apply: (value) => ({ ...plan, strength: Strength.literals.find((kind) => kind === value) ?? null }),
  },
  {
    key: "infraction",
    label: "Infraction",
    value: text(plan.infraction),
    choices: withCurrent(
      [choice(ANY, "Any infraction"), ...options.infractions.map((label) => choice(label))],
      text(plan.infraction),
    ),
    apply: (value) => ({ ...plan, infraction: orNull(value) }),
  },
]
