import { type AnswerRow, type Placement, Placement as PlacementSchema, type PlanEvent } from "@strix/contracts"
import { Schema } from "effect"
import { periodLabel } from "../game/scoresheet-format.ts"

export const LEAD_MS = 12_000

const NOUNS = {
  goals: ["goal", "goals"],
  assists: ["assist", "assists"],
  points: ["point", "points"],
  penalties: ["penalty", "penalties"],
  on_ice_for: ["goal for while on the ice", "goals for while on the ice"],
  on_ice_against: ["goal against while on the ice", "goals against while on the ice"],
} as const satisfies Record<PlanEvent, readonly [string, string]>

export const countLine = (count: number, event: PlanEvent) => `${count} ${NOUNS[event][count === 1 ? 0 : 1]}`

export const scopeLine = (games: number) => `${games} ${games === 1 ? "game" : "games"} in Strix`

const DATE_LENGTH = "YYYY-MM-DD".length

export const rowHeading = ({ gameName, date, period, clock }: AnswerRow) =>
  [gameName, date?.slice(0, DATE_LENGTH), `${periodLabel(period)} ${clock}`].filter(Boolean).join(" · ")

const isPlacedKind = Schema.is(PlacementSchema.fields.placed)

const NOT_PLACED: Placement = { videoMs: null, precisionMs: null, clipIndex: null, placed: "none" }

export const rowPlacement = ({ videoMs, precisionMs, clipIndex, placed }: AnswerRow): Placement =>
  isPlacedKind(placed) && placed !== "none" && videoMs !== null && precisionMs !== null && clipIndex !== null
    ? { videoMs, precisionMs, clipIndex, placed }
    : NOT_PLACED

export const isPlayable = (row: AnswerRow) => rowPlacement(row).placed !== "none"

export const startWithinClip = (videoMs: number, clipStartMs: number) => Math.max(0, videoMs - LEAD_MS - clipStartMs)
