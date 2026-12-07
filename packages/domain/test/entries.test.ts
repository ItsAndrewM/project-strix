import { describe, expect, it } from "vitest"
import { placeFromEntries } from "../src/index.ts"
import type { Entry, SheetEvent } from "../src/index.ts"

type Kind = "goal" | "penalty"
type Side = "home" | "away"

const event = (
  key: string,
  type: Kind,
  team: Side,
  period: number,
  clock: string,
  playerId: number | null,
): SheetEvent => ({ key, type, team, period, clock, playerId })

const entry = (
  type: Kind,
  team: Side,
  period: number,
  clock: string,
  playerId: number | null,
  videoMs: number,
): Entry => ({ type, team, period, clock, playerId, videoMs })

interface Case {
  readonly name: string
  readonly events: ReadonlyArray<SheetEvent>
  readonly entries: ReadonlyArray<Entry>
  readonly expected: ReadonlyArray<readonly [string, { readonly videoMs: number; readonly precisionMs: number }]>
}

describe("places scoresheet events from their entries", () => {
  it.each<Case>([
    {
      name: "matched",
      events: [event("g1", "goal", "away", 1, "13:57", 7009)],
      entries: [entry("goal", "away", 1, "13:57", 7009, 711_000)],
      expected: [["g1", { videoMs: 686_000, precisionMs: 60_000 }]],
    },
    {
      name: "near the start",
      events: [event("g1", "goal", "away", 1, "19:50", 7009)],
      entries: [entry("goal", "away", 1, "19:50", 7009, 10_000)],
      expected: [["g1", { videoMs: 0, precisionMs: 60_000 }]],
    },
    {
      name: "no entry",
      events: [event("g1", "goal", "away", 1, "13:57", 7009)],
      entries: [],
      expected: [],
    },
    {
      name: "other player",
      events: [event("g1", "goal", "away", 1, "13:57", 7009)],
      entries: [entry("goal", "away", 1, "13:57", 7014, 711_000)],
      expected: [],
    },
    {
      name: "same clock, two players",
      events: [event("p1", "penalty", "home", 2, "08:00", 6004), event("p2", "penalty", "home", 2, "08:00", 6010)],
      entries: [
        entry("penalty", "home", 2, "08:00", 6010, 900_000),
        entry("penalty", "home", 2, "08:00", 6004, 905_000),
      ],
      expected: [
        ["p1", { videoMs: 880_000, precisionMs: 60_000 }],
        ["p2", { videoMs: 875_000, precisionMs: 60_000 }],
      ],
    },
    {
      name: "entry without a player",
      events: [event("g1", "goal", "home", 3, "00:02", null)],
      entries: [entry("goal", "home", 3, "00:02", 6016, 765_000)],
      expected: [["g1", { videoMs: 740_000, precisionMs: 60_000 }]],
    },
    {
      name: "a clock written without its leading zero",
      events: [event("g1", "goal", "away", 3, "6:37", 7009)],
      entries: [entry("goal", "away", 3, "06:37", 7009, 400_000)],
      expected: [["g1", { videoMs: 375_000, precisionMs: 60_000 }]],
    },
  ])("$name", ({ events, entries, expected }) => {
    expect(new Map(placeFromEntries(events, entries))).toEqual(new Map(expected))
  })
})
