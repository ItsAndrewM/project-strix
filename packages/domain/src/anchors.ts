/**
 * Places scoresheet goals and penalties on the video from the moments the model sighted.
 * Sheet moments and sightings are paired in order by dynamic programming; unpaired moments
 * between two anchors in the same period are interpolated. A sighting never pairs with a moment
 * the game clock had not reached by that point in the video, since the video cannot run ahead of the game.
 */
export interface SheetMoment {
  readonly key: string
  readonly type: "goal" | "penalty"
  readonly team: "home" | "away"
  readonly period: number
  readonly elapsedSec: number
  readonly gameElapsedSec: number
}

export interface Sighting {
  readonly type: "goal" | "penalty"
  readonly team: "home" | "away"
  readonly videoMs: number
  readonly precisionMs: number
  readonly confidence: number
}

export interface Placed {
  readonly key: string
  readonly videoMs: number | null
  readonly precisionMs: number | null
  readonly placed: "anchor" | "between" | "none"
}

const PAIR_BONUS = 1000

const matches = (moment: SheetMoment, sighting: Sighting): boolean =>
  moment.type === sighting.type &&
  moment.team === sighting.team &&
  sighting.videoMs + sighting.precisionMs >= moment.gameElapsedSec * 1000

const byPeriodThenElapsed = (a: SheetMoment, b: SheetMoment): number =>
  a.period - b.period || a.elapsedSec - b.elapsedSec

const scoreTable = (moments: ReadonlyArray<SheetMoment>, sightings: ReadonlyArray<Sighting>) => {
  const table = Array.from({ length: moments.length + 1 }, () => Array.from({ length: sightings.length + 1 }, () => 0))
  for (let i = 1; i <= moments.length; i++) {
    for (let j = 1; j <= sightings.length; j++) {
      const skipped = Math.max(table[i - 1]![j]!, table[i]![j - 1]!)
      const moment = moments[i - 1]!
      const sighting = sightings[j - 1]!
      const paired = matches(moment, sighting) ? table[i - 1]![j - 1]! + PAIR_BONUS + sighting.confidence : -Infinity
      table[i]![j] = Math.max(skipped, paired)
    }
  }
  return table
}

const pairMoments = (
  moments: ReadonlyArray<SheetMoment>,
  sightings: ReadonlyArray<Sighting>,
): ReadonlyArray<Sighting | null> => {
  const table = scoreTable(moments, sightings)
  const pairs = Array.from<Sighting | null>({ length: moments.length }).fill(null)
  let i = moments.length
  let j = sightings.length
  while (i > 0 && j > 0) {
    const sighting = sightings[j - 1]!
    const pairedScore = matches(moments[i - 1]!, sighting)
      ? table[i - 1]![j - 1]! + PAIR_BONUS + sighting.confidence
      : -Infinity
    if (table[i]![j] === pairedScore) {
      pairs[i - 1] = sighting
      i--
      j--
    } else if (table[i]![j] === table[i - 1]![j]) {
      i--
    } else {
      j--
    }
  }
  return pairs
}

const interpolate = (
  moment: SheetMoment,
  before: { moment: SheetMoment; sighting: Sighting },
  after: { moment: SheetMoment; sighting: Sighting },
): Placed => {
  const span = after.moment.elapsedSec - before.moment.elapsedSec
  const fraction = span === 0 ? 0 : (moment.elapsedSec - before.moment.elapsedSec) / span
  const gap = after.sighting.videoMs - before.sighting.videoMs
  return {
    key: moment.key,
    videoMs: Math.round(before.sighting.videoMs + fraction * gap),
    precisionMs: gap,
    placed: "between",
  }
}

const anchored = (moment: SheetMoment, sighting: Sighting): Placed => ({
  key: moment.key,
  videoMs: sighting.videoMs,
  precisionMs: sighting.precisionMs,
  placed: "anchor",
})

const unplaced = (moment: SheetMoment): Placed => ({
  key: moment.key,
  videoMs: null,
  precisionMs: null,
  placed: "none",
})

const nearestAnchor = (
  moments: ReadonlyArray<SheetMoment>,
  pairs: ReadonlyArray<Sighting | null>,
  from: number,
  step: 1 | -1,
): { moment: SheetMoment; sighting: Sighting } | null => {
  const period = moments[from]!.period
  for (let i = from + step; i >= 0 && i < moments.length && moments[i]!.period === period; i += step) {
    const sighting = pairs[i]
    if (sighting) {
      return { moment: moments[i]!, sighting }
    }
  }
  return null
}

const placeOne = (
  moments: ReadonlyArray<SheetMoment>,
  pairs: ReadonlyArray<Sighting | null>,
  index: number,
): Placed => {
  const moment = moments[index]!
  const sighting = pairs[index]
  if (sighting) {
    return anchored(moment, sighting)
  }
  const before = nearestAnchor(moments, pairs, index, -1)
  const after = nearestAnchor(moments, pairs, index, 1)
  return before && after ? interpolate(moment, before, after) : unplaced(moment)
}

export const placeSheet = (
  moments: ReadonlyArray<SheetMoment>,
  sightings: ReadonlyArray<Sighting>,
): ReadonlyArray<Placed> => {
  const sortedMoments = [...moments].sort(byPeriodThenElapsed)
  const sortedSightings = [...sightings].sort((a, b) => a.videoMs - b.videoMs)
  const pairs = pairMoments(sortedMoments, sortedSightings)
  const placedByKey = new Map(
    sortedMoments.map((moment, index) => [moment.key, placeOne(sortedMoments, pairs, index)] as const),
  )
  return moments.map((moment) => placedByKey.get(moment.key)!)
}
