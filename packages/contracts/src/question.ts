import { Schema } from "effect"
import { JerseyNumber } from "./game.ts"
import { Clock } from "./scoresheet.ts"

export const PlanEvent = Schema.Literals(["goals", "assists", "points", "penalties", "on_ice_for", "on_ice_against"])
export type PlanEvent = typeof PlanEvent.Type

export const Strength = Schema.Literals(["power_play", "short_handed", "empty_net"])
export type Strength = typeof Strength.Type

export const Plan = Schema.Struct({
  event: PlanEvent,
  playerNumber: Schema.NullOr(JerseyNumber),
  team: Schema.NullOr(Schema.String),
  lastGames: Schema.NullOr(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 }))),
  period: Schema.NullOr(Schema.Int),
  strength: Schema.NullOr(Strength),
  infraction: Schema.NullOr(Schema.String),
})
export type Plan = typeof Plan.Type

export const AnswerRow = Schema.Struct({
  gameId: Schema.String,
  gameName: Schema.String,
  date: Schema.NullOr(Schema.String),
  period: Schema.Int,
  clock: Clock,
  team: Schema.String,
  text: Schema.String,
  videoMs: Schema.NullOr(Schema.Int),
  precisionMs: Schema.NullOr(Schema.Int),
  clipIndex: Schema.NullOr(Schema.Int),
  placed: Schema.String,
})
export type AnswerRow = typeof AnswerRow.Type

export const PlanOptions = Schema.Struct({
  teams: Schema.Array(Schema.String),
  numbers: Schema.Array(JerseyNumber),
  infractions: Schema.Array(Schema.String),
})
export type PlanOptions = typeof PlanOptions.Type

export const Answer = Schema.Struct({
  plan: Plan,
  unsure: Schema.Array(Schema.String),
  count: Schema.Int,
  rows: Schema.Array(AnswerRow),
  gamesInScope: Schema.Int,
  notes: Schema.Array(Schema.String),
  options: PlanOptions,
})
export type Answer = typeof Answer.Type

export const AskedQuestion = Schema.Struct({
  id: Schema.String,
  text: Schema.String,
  plan: Plan,
  by: Schema.String,
  at: Schema.Int,
})
export type AskedQuestion = typeof AskedQuestion.Type
