/**
 * Turns a typed question into a `Plan` with one Clef call and no video. Each chip of the plan is one pick-one
 * question over the real choices plus `none`; the model never writes a number or a row. `planFrom` never throws on a
 * malformed or partial answer set: a missing answer is `none` with the chip marked unsure. A failed call throws to
 * the route, which answers the `FALLBACK_PLAN` with every chip unsure.
 */
import {
  ClefAnswer,
  type ClefQuestion,
  type ClefResponse,
  type Plan,
  PlanEvent,
  type PlanOptions,
  Strength,
} from "@strix/contracts"
import { Schema } from "effect"
import { type Clef, clefFor } from "../classify/clef.ts"
import type { Env } from "../env.ts"

export interface Planned {
  readonly plan: Plan
  readonly unsure: ReadonlyArray<string>
}

export interface Planner {
  plan(text: string, options: PlanOptions): Promise<Planned>
}

export const CHIPS = ["event", "player", "team", "games", "period", "strength", "infraction"] as const
type Chip = (typeof CHIPS)[number]

const NONE = "none"
const MIN_CONFIDENCE = 0.5
const MIN_CHOICES = 2
export const MAX_GAMES = 10

const EVENTS = {
  goals: "goals scored by the player, or by the team when no player is named",
  assists: "assists by the player",
  points: "goals and assists by the player",
  penalties: "penalties taken by the player, or by the team when no player is named",
  on_ice_for: "goals scored by the player's team while the player was on the ice",
  on_ice_against: "goals scored against the player's team while the player was on the ice",
} satisfies Record<PlanEvent, string>

const STRENGTHS = {
  power_play: "goals scored on a power play",
  short_handed: "goals scored short-handed",
  empty_net: "goals scored into an empty net",
} satisfies Record<Strength, string>

const GAME_COUNTS = Array.from({ length: MAX_GAMES }, (_, index) => String(index + 1))
const PERIODS = { "1": "the first period", "2": "the second period", "3": "the third period", overtime: "overtime" }

const describeAll = (keys: ReadonlyArray<string>, describe: (key: string) => string): Record<string, string> =>
  Object.fromEntries(keys.map((key) => [key, describe(key)]))

const indexKeys = (prefix: string, titles: ReadonlyArray<string>): Record<string, string> =>
  Object.fromEntries(titles.map((title, index) => [`${prefix}_${index}`, title]))

const titleOf = (prefix: string, titles: ReadonlyArray<string>, key: string | null): string | null =>
  key === null ? null : (indexKeys(prefix, titles)[key] ?? null)

const realChoices = (options: PlanOptions) => ({
  event: EVENTS,
  player: describeAll(options.numbers.map(String), (number) => `jersey number ${number}`),
  team: indexKeys("team", options.teams),
  games: { all: "every game", ...describeAll(GAME_COUNTS, (count) => `the last ${count} games`) },
  period: { any: "any period", ...PERIODS },
  strength: STRENGTHS,
  infraction: indexKeys("infraction", options.infractions),
})

const INSTRUCTIONS = {
  event: "What does the question count?",
  player: "Which player is the question about?",
  team: "Which team is the question about?",
  games: "Which games does the question cover?",
  period: "Which period does the question ask about?",
  strength: "Which game strength does the question ask about?",
  infraction: "Which kind of penalty does the question ask about?",
} satisfies Record<Chip, string>

const NONE_DESCRIPTION = "the question does not say, or none of the others fit"

const questionsFor = (options: PlanOptions): Record<string, ClefQuestion> =>
  Object.fromEntries(
    CHIPS.flatMap((chip) => {
      const choices = realChoices(options)[chip]
      if (Object.keys(choices).length < MIN_CHOICES) return []
      const question: ClefQuestion = {
        type: "choice",
        instructions: INSTRUCTIONS[chip],
        criteria: { ...choices, [NONE]: NONE_DESCRIPTION },
      }
      return [[chip, question] as const]
    }),
  )

interface Pick {
  readonly value: string | null
  readonly unsure: boolean
}

type Answers = ClefResponse["answers"] | null | undefined
const decodeAnswer = Schema.decodeUnknownOption(ClefAnswer)

const pickFor = (answers: Answers, options: PlanOptions, chip: Chip): Pick => {
  const offered = Object.keys(realChoices(options)[chip])
  if (offered.length < MIN_CHOICES) return { value: null, unsure: false }
  const decoded = decodeAnswer(answers?.[chip])
  if (decoded._tag === "None" || decoded.value.type !== "choice") return { value: null, unsure: true }
  const answer = decoded.value
  const lowConfidence = answer.confidence < MIN_CONFIDENCE
  if (answer.choice === NONE) return { value: null, unsure: lowConfidence }
  return offered.includes(answer.choice)
    ? { value: answer.choice, unsure: lowConfidence }
    : { value: null, unsure: true }
}

export const FALLBACK_PLAN: Plan = {
  event: "goals",
  playerNumber: null,
  team: null,
  lastGames: null,
  period: null,
  strength: null,
  infraction: null,
}

const decodeEvent = Schema.decodeUnknownOption(PlanEvent)
const decodeStrength = Schema.decodeUnknownOption(Strength)
const PERIOD_NUMBERS = new Map([
  ["1", 1],
  ["2", 2],
  ["3", 3],
  ["overtime", 4],
])

const planFrom = (answers: Answers, options: PlanOptions): Planned => {
  const picks = {
    event: pickFor(answers, options, "event"),
    player: pickFor(answers, options, "player"),
    team: pickFor(answers, options, "team"),
    games: pickFor(answers, options, "games"),
    period: pickFor(answers, options, "period"),
    strength: pickFor(answers, options, "strength"),
    infraction: pickFor(answers, options, "infraction"),
  } satisfies Record<Chip, Pick>
  const event = decodeEvent(picks.event.value)
  const strength = decodeStrength(picks.strength.value)
  const games = picks.games.value === null || picks.games.value === "all" ? null : Number(picks.games.value)
  const player = picks.player.value === null ? null : Number(picks.player.value)
  const period = picks.period.value === null ? null : (PERIOD_NUMBERS.get(picks.period.value) ?? null)
  const plan: Plan = {
    event: event._tag === "Some" ? event.value : FALLBACK_PLAN.event,
    playerNumber: player,
    team: titleOf("team", options.teams, picks.team.value),
    lastGames: games,
    period: picks.period.value === "any" ? null : period,
    strength: strength._tag === "Some" ? strength.value : null,
    infraction: titleOf("infraction", options.infractions, picks.infraction.value),
  }
  const unsure = CHIPS.filter((chip) => picks[chip].unsure || (chip === "event" && event._tag === "None"))
  return { plan, unsure }
}

export const clefPlanner = (clef: Clef): Planner => ({
  plan: async (text, options) => {
    const response = await clef.run({ model: "clef-omni", state: text, questions: questionsFor(options) })
    return planFrom(response.answers, options)
  },
})

export const plannerFor = async (env: Env): Promise<Planner> => {
  if (env.FIXTURES !== "1") return clefPlanner(await clefFor(env))
  const { fixturePlanner } = await import("./fixture-planner.ts")
  return fixturePlanner()
}
