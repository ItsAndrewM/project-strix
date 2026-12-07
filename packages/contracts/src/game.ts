import { Effect, Schema } from "effect"

export const Side = Schema.Literals(["home", "away"])
export type Side = typeof Side.Type

export const ManualMode = Schema.Literals(["auto", "review"])
export type ManualMode = typeof ManualMode.Type

export const Mode = Schema.Literals(["auto", "review", "scoresheet"])
export type Mode = typeof Mode.Type

export const Level = Schema.Literals(["youth-running", "youth-stop", "junior-pro"])
export type Level = typeof Level.Type

export const JerseyNumber = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 99 }))
export type JerseyNumber = typeof JerseyNumber.Type

export const Team = Schema.Struct({
  name: Schema.NonEmptyString,
  jersey: Schema.NonEmptyString,
  roster: Schema.Array(JerseyNumber),
})
export type Team = typeof Team.Type

const Percent = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 100 }))

export const Thresholds = Schema.Struct({
  autoSave: Percent,
  draft: Percent,
  period: Percent,
  scorer: Percent,
  assist: Percent,
})
export type Thresholds = typeof Thresholds.Type

export const Timing = Schema.Struct({
  periodMinutes: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 60 })),
  intermissionMin: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
  ambiguousMin: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)),
})
export type Timing = typeof Timing.Type

const Pixels = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))

const Extent = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))

export const Crop = Schema.Struct({ x: Pixels, y: Pixels, width: Extent, height: Extent })
export type Crop = typeof Crop.Type

export const Source = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("url"), url: Schema.String }),
  Schema.Struct({ kind: Schema.Literal("urls"), urls: Schema.NonEmptyArray(Schema.String) }),
  Schema.Struct({ kind: Schema.Literal("upload"), key: Schema.String }),
])
export type Source = typeof Source.Type

export const GameStatus = Schema.Literals(["created", "probing", "slicing", "classifying", "ready", "failed"])
export type GameStatus = typeof GameStatus.Type

export const GameCounts = Schema.Struct({
  clips: Schema.Int,
  classified: Schema.Int,
  events: Schema.Int,
  drafts: Schema.Int,
  needs: Schema.Int,
})
export type GameCounts = typeof GameCounts.Type

export const NewGame = Schema.Struct({
  name: Schema.NonEmptyString,
  home: Team,
  away: Team,
  mode: ManualMode,
  level: Level,
  thresholds: Schema.optional(Thresholds),
  timing: Schema.optional(Timing),
})
export type NewGame = typeof NewGame.Type

export const GamesheetLink = Schema.Struct({
  gameId: Schema.Int,
  seasonId: Schema.Int,
  surfaceId: Schema.NullOr(Schema.String),
  scheduledStart: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type GamesheetLink = typeof GamesheetLink.Type

export const Game = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  home: Team,
  away: Team,
  mode: Mode,
  level: Level,
  thresholds: Thresholds,
  timing: Timing,
  status: GameStatus,
  failure: Schema.NullOr(Schema.String),
  crop: Schema.NullOr(Crop),
  source: Schema.NullOr(Source),
  durationMs: Schema.NullOr(Schema.Int),
  createdAt: Schema.Int,
  counts: GameCounts,
  gamesheet: Schema.NullOr(GamesheetLink).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
  videoGameId: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type Game = typeof Game.Type

export const DEFAULT_THRESHOLDS: Thresholds = { autoSave: 80, draft: 40, period: 85, scorer: 70, assist: 50 }

export const TIMING_PRESETS = {
  "youth-running": { periodMinutes: 15, intermissionMin: 1, ambiguousMin: 0.5 },
  "youth-stop": { periodMinutes: 15, intermissionMin: 3, ambiguousMin: 1 },
  "junior-pro": { periodMinutes: 20, intermissionMin: 8, ambiguousMin: 3 },
} satisfies Record<Level, Timing>
