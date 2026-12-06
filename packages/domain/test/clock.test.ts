import { describe, expect, it } from "vitest"
import { clockSeconds, elapsedInPeriodSec } from "../src/index.ts"

describe("clockSeconds", () => {
  it.each([
    { clock: "11:55", seconds: 715 },
    { clock: "00:59", seconds: 59 },
    { clock: "20:00", seconds: 1200 },
  ])("reads $clock as $seconds s", ({ clock, seconds }) => {
    expect(clockSeconds(clock)).toBe(seconds)
  })
})

describe("elapsedInPeriodSec", () => {
  it.each([
    { clockSec: 715, periodMinutes: 20, elapsed: 485 },
    { clockSec: 0, periodMinutes: 15, elapsed: 900 },
    { clockSec: 900, periodMinutes: 15, elapsed: 0 },
  ])(
    "is $elapsed s with $clockSec s left of a $periodMinutes minute period",
    ({ clockSec, periodMinutes, elapsed }) => {
      expect(elapsedInPeriodSec(clockSec, periodMinutes)).toBe(elapsed)
    },
  )
})
