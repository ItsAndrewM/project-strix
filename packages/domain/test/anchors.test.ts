import { describe, expect, it } from "vitest"
import { placeSheet } from "../src/index.ts"
import type { SheetMoment, Sighting } from "../src/index.ts"

type Side = "home" | "away"
type Kind = "goal" | "penalty"

const moment = (
  key: string,
  type: Kind,
  team: Side,
  period: number,
  elapsedSec: number,
  gameElapsedSec: number,
): SheetMoment => ({
  key,
  type,
  team,
  period,
  elapsedSec,
  gameElapsedSec,
})

const sighting = (type: Kind, team: Side, videoMs: number, precisionMs: number, confidence: number): Sighting => ({
  type,
  team,
  videoMs,
  precisionMs,
  confidence,
})

const anchor = (key: string, videoMs: number, precisionMs: number) => ({
  key,
  videoMs,
  precisionMs,
  placed: "anchor",
})
const between = (key: string, videoMs: number, precisionMs: number) => ({
  key,
  videoMs,
  precisionMs,
  placed: "between",
})
const none = (key: string) => ({ key, videoMs: null, precisionMs: null, placed: "none" })

describe("places scoresheet events from model sightings", () => {
  it.each([
    {
      name: "anchored and between",
      moments: [
        moment("g1", "goal", "home", 1, 300, 300),
        moment("g2", "goal", "away", 1, 600, 600),
        moment("p1", "penalty", "home", 1, 900, 900),
        moment("g3", "goal", "home", 2, 120, 1320),
      ],
      sightings: [
        sighting("goal", "home", 400_000, 30_000, 90),
        sighting("penalty", "home", 1_000_000, 30_000, 70),
        sighting("goal", "home", 2_500_000, 10_000, 85),
      ],
      expected: [
        anchor("g1", 400_000, 30_000),
        between("g2", 700_000, 600_000),
        anchor("p1", 1_000_000, 30_000),
        anchor("g3", 2_500_000, 10_000),
      ],
    },
    {
      name: "a false sighting is ignored",
      moments: [moment("g1", "goal", "home", 1, 300, 300)],
      sightings: [sighting("goal", "away", 50_000, 30_000, 45), sighting("goal", "home", 400_000, 30_000, 90)],
      expected: [anchor("g1", 400_000, 30_000)],
    },
    {
      name: "more matches beat one confident match",
      moments: [moment("g1", "goal", "home", 1, 300, 300), moment("g2", "goal", "home", 1, 900, 900)],
      sightings: [sighting("goal", "home", 400_000, 30_000, 50), sighting("goal", "home", 1_000_000, 30_000, 95)],
      expected: [anchor("g1", 400_000, 30_000), anchor("g2", 1_000_000, 30_000)],
    },
    {
      name: "an anchor on one side only",
      moments: [moment("g1", "goal", "home", 1, 300, 300), moment("g2", "goal", "away", 1, 600, 600)],
      sightings: [sighting("goal", "home", 400_000, 30_000, 90)],
      expected: [anchor("g1", 400_000, 30_000), none("g2")],
    },
    {
      name: "no bracket across periods",
      moments: [
        moment("g1", "goal", "home", 1, 300, 300),
        moment("g2", "goal", "away", 2, 60, 1260),
        moment("g3", "goal", "home", 2, 120, 1320),
      ],
      sightings: [sighting("goal", "home", 400_000, 30_000, 90), sighting("goal", "home", 2_500_000, 10_000, 85)],
      expected: [anchor("g1", 400_000, 30_000), none("g2"), anchor("g3", 2_500_000, 10_000)],
    },
    {
      name: "a sighting cannot be a goal the clock has not reached",
      moments: [moment("g1", "goal", "home", 1, 300, 300), moment("g2", "goal", "home", 3, 120, 2520)],
      sightings: [sighting("goal", "home", 400_000, 30_000, 90)],
      expected: [anchor("g1", 400_000, 30_000), none("g2")],
    },
    {
      name: "nothing sighted",
      moments: [moment("g1", "goal", "home", 1, 300, 300)],
      sightings: [],
      expected: [none("g1")],
    },
  ])("$name", ({ moments, sightings, expected }) => {
    expect(placeSheet(moments, sightings)).toEqual(expected)
  })
})
