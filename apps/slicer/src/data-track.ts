/**
 * Turns the packets of one recording's data track into what the worker needs: when the recording started on the wall
 * clock, which GameSheet game it shows, and the video time at which each goal and penalty was entered. An event is
 * entered when the sheet that first shows it was updated, read from the sheet's own `timestamp`, or else at the packet
 * that first shows it. Events already present in the first packet that carries a game sheet were entered before the
 * recording began and are not reported, except the one that sheet's update added (`data.event`) when that update falls
 * inside the recording: the stream drops the sheet five minutes after its last update, so a recording that starts in
 * a quiet stretch first sees the sheet when the next event is entered.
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

interface Sheet {
  readonly game: JsonObject
  readonly updatedMs: number | null
  readonly added: ReadonlySet<string>
}

const sheetOf = (score: JsonObject, wallAtZeroMs: number | null): Sheet | null => {
  const { gamesheet } = score
  if (!isJsonObject(gamesheet) || !isJsonObject(gamesheet.data)) return null
  const { game, event } = gamesheet.data
  if (!isJsonObject(game)) return null
  const updatedMs =
    wallAtZeroMs !== null && Number.isInteger(gamesheet.timestamp) ? Number(gamesheet.timestamp) - wallAtZeroMs : null
  return {
    game,
    updatedMs: updatedMs !== null && updatedMs >= 0 ? updatedMs : null,
    added: new Set(isJsonObject(event) ? Object.keys(event) : []),
  }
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

const entriesOf = (game: JsonObject, ptsMs: number, seen: Set<string>, isNew: (id: string) => boolean): Entry[] => {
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
        const entry = isNew(id) ? entryOf(ptsMs, kind, side, event) : null
        if (entry !== null) entries.push(entry)
      }
    }
  }
  return entries
}

const scoreOf = (bytes: Uint8Array): JsonObject | null => {
  const { handler, payload } = payloadOf(bytes)
  return handler === "score" && payload !== null ? parse(payload) : null
}

export const readDataTrack = (packets: ReadonlyArray<DataPacket>): ReadonlyArray<DataProgress> => {
  const scores = packets.flatMap(({ ptsMs, bytes }) => {
    const score = scoreOf(bytes)
    return score === null ? [] : [{ ptsMs, score }]
  })
  const wallAtZeroMs = median(
    scores.flatMap(({ ptsMs, score }) => (Number.isInteger(score.timestamp) ? [Number(score.timestamp) - ptsMs] : [])),
  )
  const entries: Entry[] = []
  const seen = new Set<string>()
  let gameIdInVideo: number | null = null
  let sawSheet = false
  for (const { ptsMs, score } of scores) {
    const sheet = sheetOf(score, wallAtZeroMs)
    if (sheet === null) continue
    gameIdInVideo = idOf(sheet.game.scheduled_game_id) ?? gameIdInVideo
    const { updatedMs, added } = sheet
    const enteredMs = updatedMs !== null && updatedMs <= ptsMs ? updatedMs : ptsMs
    const isNew = sawSheet ? () => true : (id: string) => updatedMs !== null && added.has(id)
    entries.push(...entriesOf(sheet.game, enteredMs, seen, isNew))
    sawSheet = true
  }
  return [{ kind: "recording", wallAtZeroMs, gameIdInVideo }, ...entries, { kind: "done" }]
}
