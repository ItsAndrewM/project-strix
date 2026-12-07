/**
 * Places scoresheet events from the moment each was entered, as read from data inside the video.
 * An event pairs with an unused entry of the same type, team, period and clock (compared in seconds,
 * since the scoresheet may write `6:37` where the video writes `06:37`); when both carry a player id
 * the ids must agree. Each entry is used once, earliest first.
 */
import { clockSeconds } from "./clock.ts"

export interface Entry {
  readonly type: "goal" | "penalty"
  readonly team: "home" | "away"
  readonly period: number
  readonly clock: string
  readonly playerId: number | null
  readonly videoMs: number
}

export interface SheetEvent {
  readonly key: string
  readonly type: "goal" | "penalty"
  readonly team: "home" | "away"
  readonly period: number
  readonly clock: string
  readonly playerId: number | null
}

export const ENTRY_LEAD_MS = 25_000
export const ENTRY_PRECISION_MS = 60_000

const pairs = (event: SheetEvent, entry: Entry): boolean =>
  event.type === entry.type &&
  event.team === entry.team &&
  event.period === entry.period &&
  clockSeconds(event.clock) === clockSeconds(entry.clock) &&
  (event.playerId === null || entry.playerId === null || event.playerId === entry.playerId)

export const placeFromEntries = (
  events: ReadonlyArray<SheetEvent>,
  entries: ReadonlyArray<Entry>,
): ReadonlyMap<string, { readonly videoMs: number; readonly precisionMs: number }> => {
  const unused = entries.toSorted((a, b) => a.videoMs - b.videoMs)
  const placed = new Map<string, { readonly videoMs: number; readonly precisionMs: number }>()
  for (const event of events) {
    const entry = unused.find((candidate) => pairs(event, candidate))
    if (entry === undefined) continue
    unused.splice(unused.indexOf(entry), 1)
    placed.set(event.key, {
      videoMs: Math.max(0, entry.videoMs - ENTRY_LEAD_MS),
      precisionMs: ENTRY_PRECISION_MS,
    })
  }
  return placed
}
