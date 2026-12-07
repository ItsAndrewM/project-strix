import { Effect, Schema } from "effect"
import { JerseyNumber, Level, Side } from "./game.ts"

export const Clock = Schema.String.check(Schema.isPattern(/^\d{1,3}:[0-5]\d$/))
export type Clock = typeof Clock.Type

export const SheetPlayer = Schema.Struct({
  id: Schema.Int,
  number: Schema.NullOr(JerseyNumber),
  name: Schema.String,
  position: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type SheetPlayer = typeof SheetPlayer.Type

export const SheetTeam = Schema.Struct({
  id: Schema.Int,
  title: Schema.NonEmptyString,
  players: Schema.Array(SheetPlayer),
})
export type SheetTeam = typeof SheetTeam.Type

export const SheetGoal = Schema.Struct({
  key: Schema.String,
  team: Side,
  period: Schema.Int,
  clock: Clock,
  scorerId: Schema.NullOr(Schema.Int),
  assistIds: Schema.Array(Schema.Int),
  powerPlay: Schema.Boolean,
  shortHanded: Schema.Boolean,
  emptyNet: Schema.Boolean,
  onIceFor: Schema.Array(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
  onIceAgainst: Schema.Array(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type SheetGoal = typeof SheetGoal.Type

export const SheetPenalty = Schema.Struct({
  key: Schema.String,
  team: Side,
  period: Schema.Int,
  clock: Clock,
  playerId: Schema.NullOr(Schema.Int),
  label: Schema.NullOr(Schema.String),
  minutes: Schema.NullOr(Schema.Int),
})
export type SheetPenalty = typeof SheetPenalty.Type

export const Scoresheet = Schema.Struct({
  gamesheetGameId: Schema.Int,
  seasonId: Schema.Int,
  fetchedAt: Schema.Int,
  scheduledStart: Schema.NullOr(Schema.String),
  periodMinutes: Schema.Array(Schema.Int),
  home: SheetTeam,
  away: SheetTeam,
  goals: Schema.Array(SheetGoal),
  penalties: Schema.Array(SheetPenalty),
})
export type Scoresheet = typeof Scoresheet.Type

export const Placement = Schema.Struct({
  videoMs: Schema.NullOr(Schema.Int),
  precisionMs: Schema.NullOr(Schema.Int),
  clipIndex: Schema.NullOr(Schema.Int),
  placed: Schema.Literals(["entry", "anchor", "between", "none"]),
})
export type Placement = typeof Placement.Type

export const PlacedScoresheet = Schema.Struct({
  scoresheet: Scoresheet,
  placements: Schema.Record(Schema.String, Placement),
})
export type PlacedScoresheet = typeof PlacedScoresheet.Type

export const SeasonGame = Schema.Struct({
  gamesheetGameId: Schema.Int,
  scheduledStart: Schema.NullOr(Schema.String),
  home: Schema.String,
  away: Schema.String,
  homeScore: Schema.NullOr(Schema.Int),
  awayScore: Schema.NullOr(Schema.Int),
  surfaceId: Schema.NullOr(Schema.String),
  livebarnUrl: Schema.NullOr(Schema.String),
  strixGameId: Schema.NullOr(Schema.String),
})
export type SeasonGame = typeof SeasonGame.Type

export const SeasonGamesPage = Schema.Struct({
  games: Schema.Array(SeasonGame),
  nextOffset: Schema.NullOr(Schema.Int),
  surfaces: Schema.Literals(["ok", "unavailable"]),
})
export type SeasonGamesPage = typeof SeasonGamesPage.Type

export const NewImport = Schema.Struct({
  gamesheetGameId: Schema.Int,
  homeJersey: Schema.NonEmptyString,
  awayJersey: Schema.NonEmptyString,
  level: Level,
})
export type NewImport = typeof NewImport.Type
