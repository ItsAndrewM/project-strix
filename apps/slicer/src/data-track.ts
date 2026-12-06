/**
 * Turns the packets of one recording's data track into what the worker needs: when the recording started on the wall
 * clock, which GameSheet game it shows, and the video time at which each goal and penalty first appears. Events
 * already present in the first packet that carries a game sheet were entered before the recording began and are not
 * reported.
 */
import { payloadOf } from "./amf.ts"
import { type DataProgress, isJsonObject, type JsonObject, type JsonValue, textOf } from "./protocol.ts"

export interface DataPacket {
  readonly ptsMs: number
  readonly bytes: Uint8Array
}

type Entry = Extract<DataProgress, { kind: "entry" }>

const SIDES = [
  ["home", "home"],
  ["visitor", "away"],
] as const

const KINDS = [
  ["goals", "goal", "scorer"],
  ["penalties", "penalty", "offender"],
] as const

const DIGITS = /^\d+$/
const TIME = /^(\d{2}):(\d{2}:\d{2})$/

const idOf = (value: JsonValue | undefined): number | null => {
  const text = textOf(value)
  return text !== null && DIGITS.test(text) ? Number(text) : null
}

const parse = (payload: string): JsonObject | null => {
  try {
    const value: JsonValue = JSON.parse(payload)
    return isJsonObject(value) ? value : null
  } catch {
    return null
  }
}

const gameOf = (score: JsonObject): JsonObject | null => {
  const { gamesheet } = score
  if (!isJsonObject(gamesheet) || !isJsonObject(gamesheet.data)) return null
  return isJsonObject(gamesheet.data.game) ? gamesheet.data.game : null
}

const entryOf = (
  ptsMs: number,
  [, type, who]: (typeof KINDS)[number],
  side: Entry["side"],
  event: JsonValue | undefined,
): Entry | null => {
  if (!isJsonObject(event)) return null
  const match = TIME.exec(textOf(event.time) ?? "")
  if (match === null) return null
  const person = isJsonObject(event[who]) ? event[who].id : undefined
  return { kind: "entry", ptsMs, type, side, period: Number(match[1]), clock: match[2] ?? "", playerId: idOf(person) }
}

const median = (values: number[]): number | null => {
  if (values.length === 0) return null
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : Math.round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2)
}

const entriesOf = (game: JsonObject, ptsMs: number, seen: Set<string>, report: boolean): Entry[] => {
  const entries: Entry[] = []
  for (const [sideKey, side] of SIDES) {
    const team = game[sideKey]
    if (!isJsonObject(team)) continue
    for (const kind of KINDS) {
      const events = team[kind[0]]
      for (const [id, event] of isJsonObject(events) ? Object.entries(events) : []) {
        const name = `${side}:${kind[1]}:${id}`
        if (seen.has(name)) continue
        seen.add(name)
        const entry = report ? entryOf(ptsMs, kind, side, event) : null
        if (entry !== null) entries.push(entry)
      }
    }
  }
  return entries
}

export const readDataTrack = (packets: ReadonlyArray<DataPacket>): ReadonlyArray<DataProgress> => {
  const offsets: number[] = []
  const entries: Entry[] = []
  const seen = new Set<string>()
  let gameIdInVideo: number | null = null
  let sawSheet = false
  for (const { ptsMs, bytes } of packets) {
    const { handler, payload } = payloadOf(bytes)
    const score = handler === "score" && payload !== null ? parse(payload) : null
    if (score === null) continue
    if (Number.isInteger(score.timestamp)) offsets.push(Number(score.timestamp) - ptsMs)
    const game = gameOf(score)
    if (game === null) continue
    gameIdInVideo = idOf(game.scheduled_game_id) ?? gameIdInVideo
    entries.push(...entriesOf(game, ptsMs, seen, sawSheet))
    sawSheet = true
  }
  return [{ kind: "recording", wallAtZeroMs: median(offsets), gameIdInVideo }, ...entries, { kind: "done" }]
}
