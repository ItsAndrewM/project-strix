import { describe, expect, it } from "vitest"
import { readDataTrack } from "../src/data-track.ts"
import type { DataProgress, JsonObject } from "../src/protocol.ts"

const text = (value: string): number[] => [...Buffer.from(value, "utf8")]
const u16 = (value: number): number[] => [value >> 8, value & 0xff]
const u32 = (value: number): number[] => [value >>> 24, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff]
const key = (name: string): number[] => [...u16(Buffer.byteLength(name)), ...text(name)]

const stringValue = (value: string): number[] =>
  Buffer.byteLength(value) > 0xffff
    ? [0x0c, ...u32(Buffer.byteLength(value)), ...text(value)]
    : [0x02, ...u16(Buffer.byteLength(value)), ...text(value)]

const END = [0x00, 0x00, 0x09]

const packetBytes = (handler: string, members: number[]): Uint8Array =>
  Uint8Array.from([0x02, ...u16(handler.length), ...text(handler), 0x03, ...members, ...END])

const scorePacket = (payload: JsonObject, pad = ""): Uint8Array =>
  packetBytes("score", [
    ...key("wowzaConverter"),
    ...stringValue("basic_string"),
    ...key("payload"),
    ...stringValue(JSON.stringify(pad === "" ? payload : { ...payload, pad })),
  ])

const rawScorePacket = (payload: string): Uint8Array =>
  packetBytes("score", [...key("payload"), ...stringValue(payload)])

const sdesPacket = (): Uint8Array =>
  packetBytes("onSDES", [
    ...key("items"),
    0x08,
    ...u32(1),
    ...key("cname"),
    ...stringValue("someone"),
    ...END,
    ...key("seq"),
    0x00,
    ...Array<number>(8).fill(0),
  ])

const scoreboardPacket = (): Uint8Array =>
  packetBytes("scoreboard", [
    ...key("wowzaConverter"),
    ...stringValue("basic_string"),
    ...key("flag"),
    0x01,
    0x01,
    ...key("nothing"),
    0x05,
    ...key("nested"),
    0x03,
    ...key("n"),
    0x00,
    ...Array<number>(8).fill(0),
    ...END,
    ...key("payload"),
    ...stringValue(JSON.stringify({ timestamp: 1 })),
  ])

interface Sheet {
  readonly [team: string]: { goals?: JsonObject; penalties?: JsonObject }
}

const sheetOf = (game: Sheet, id: string | null = "5001"): JsonObject => {
  const body: JsonObject = id === null ? game : { scheduled_game_id: id, ...game }
  return { gamesheet: { data: { game: body } } }
}

const updatedSheetOf = (game: Sheet, updatedAtMs: number | null, eventId: string): JsonObject => {
  const event = { [eventId]: { id: eventId, type: "GameEvent.Goal" } }
  const body: JsonObject = { scheduled_game_id: "5001", ...game }
  return { gamesheet: { timestamp: updatedAtMs, data: { game: body, event } } }
}

const AWAY_GOAL = { a1: { scorer: { id: "7009" }, time: "01:19:50" } }
const HOME_PENALTY = { b1: { offender: { id: "6004" }, time: "01:19:20" } }

const WALL = 1_700_000_000_000
const at = (ptsMs: number, bytes: Uint8Array) => ({ ptsMs, bytes })
const stamp = (ptsMs: number, sheet: JsonObject = {}) => at(ptsMs, scorePacket({ timestamp: WALL + ptsMs, ...sheet }))

const RECORDING = { kind: "recording", wallAtZeroMs: WALL, gameIdInVideo: 5001 } as const
const DONE = { kind: "done" } as const

describe("reads a recording's data track", () => {
  it.for<[string, Parameters<typeof readDataTrack>[0], ReadonlyArray<DataProgress>]>([
    [
      "entries are the first sight of each event",
      [
        stamp(1000, sheetOf({})),
        stamp(3500, sheetOf({ visitor: { goals: AWAY_GOAL } })),
        stamp(6000, sheetOf({ visitor: { goals: AWAY_GOAL }, home: { penalties: HOME_PENALTY } })),
      ],
      [
        RECORDING,
        { kind: "entry", ptsMs: 3500, type: "goal", side: "away", period: 1, clock: "19:50", playerId: 7009 },
        { kind: "entry", ptsMs: 6000, type: "penalty", side: "home", period: 1, clock: "19:20", playerId: 6004 },
        DONE,
      ],
    ],
    [
      "events entered before the recording are not reported",
      [
        stamp(1000, sheetOf({ visitor: { goals: AWAY_GOAL } })),
        stamp(
          3500,
          sheetOf({ visitor: { goals: { ...AWAY_GOAL, a2: { scorer: { id: "7010" }, time: "02:05:00" } } } }),
        ),
      ],
      [
        RECORDING,
        { kind: "entry", ptsMs: 3500, type: "goal", side: "away", period: 2, clock: "05:00", playerId: 7010 },
        DONE,
      ],
    ],
    [
      "warm-up has a clock and no game",
      [stamp(1000), stamp(3500), stamp(6000)],
      [{ kind: "recording", wallAtZeroMs: 1_700_000_000_000, gameIdInVideo: null }, DONE],
    ],
    [
      "other handlers and broken payloads are skipped",
      [
        at(500, scoreboardPacket()),
        at(800, sdesPacket()),
        at(900, rawScorePacket("{")),
        stamp(1000, sheetOf({})),
        stamp(3500, sheetOf({ visitor: { goals: AWAY_GOAL } })),
      ],
      [
        RECORDING,
        { kind: "entry", ptsMs: 3500, type: "goal", side: "away", period: 1, clock: "19:50", playerId: 7009 },
        DONE,
      ],
    ],
    [
      "overtime",
      [
        stamp(1000, sheetOf({})),
        stamp(3500, sheetOf({ home: { goals: { c1: { scorer: { id: "1" }, time: "04:03:10" } } } })),
      ],
      [
        RECORDING,
        { kind: "entry", ptsMs: 3500, type: "goal", side: "home", period: 4, clock: "03:10", playerId: 1 },
        DONE,
      ],
    ],
    [
      "a payload past 65,535 bytes",
      [
        at(1000, scorePacket({ timestamp: 1_700_000_001_000, ...sheetOf({}) }, "x".repeat(70_000))),
        at(
          3500,
          scorePacket(
            { timestamp: 1_700_000_003_500, ...sheetOf({ visitor: { goals: AWAY_GOAL } }) },
            "x".repeat(70_000),
          ),
        ),
      ],
      [
        RECORDING,
        { kind: "entry", ptsMs: 3500, type: "goal", side: "away", period: 1, clock: "19:50", playerId: 7009 },
        DONE,
      ],
    ],
    [
      "events with no player or a bad clock",
      [
        stamp(1000, sheetOf({})),
        stamp(
          3500,
          sheetOf({
            home: {
              goals: { d1: { scorer: { id: "n/a" }, time: "01:00:10" }, d2: { scorer: { id: "5" }, time: "soon" } },
            },
          }),
        ),
      ],
      [
        RECORDING,
        { kind: "entry", ptsMs: 3500, type: "goal", side: "home", period: 1, clock: "00:10", playerId: null },
        DONE,
      ],
    ],
    [
      "an event that arrives with the first sheet of the recording is entered",
      [
        stamp(1000),
        stamp(
          740_000,
          updatedSheetOf({ visitor: { goals: AWAY_GOAL }, home: { penalties: HOME_PENALTY } }, WALL + 728_000, "b1"),
        ),
      ],
      [
        RECORDING,
        { kind: "entry", ptsMs: 728_000, type: "penalty", side: "home", period: 1, clock: "19:20", playerId: 6004 },
        DONE,
      ],
    ],
    [
      "an entry uses the sheet's update time, not the packet's",
      [stamp(1000, sheetOf({})), stamp(30_000, updatedSheetOf({ visitor: { goals: AWAY_GOAL } }, WALL + 21_000, "a1"))],
      [
        RECORDING,
        { kind: "entry", ptsMs: 21_000, type: "goal", side: "away", period: 1, clock: "19:50", playerId: 7009 },
        DONE,
      ],
    ],
    [
      "a sheet updated before the recording began enters nothing",
      [stamp(1000), stamp(5000, updatedSheetOf({ visitor: { goals: AWAY_GOAL } }, WALL - 60_000, "a1"))],
      [RECORDING, DONE],
    ],
    [
      "a missing update time falls back to the packet's time",
      [stamp(1000, sheetOf({})), stamp(30_000, updatedSheetOf({ visitor: { goals: AWAY_GOAL } }, null, "a1"))],
      [
        RECORDING,
        { kind: "entry", ptsMs: 30_000, type: "goal", side: "away", period: 1, clock: "19:50", playerId: 7009 },
        DONE,
      ],
    ],
    ["nothing", [], [{ kind: "recording", wallAtZeroMs: null, gameIdInVideo: null }, DONE]],
  ])("%s", ([, packets, expected]) => {
    expect(readDataTrack(packets)).toEqual(expected)
  })
})
