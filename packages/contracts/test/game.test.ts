import { Exit, Schema } from "effect"
import { describe, expect, it } from "vitest"
import { Crop, DEFAULT_THRESHOLDS, Game, NewGame, Scoresheet, TIMING_PRESETS } from "../src/index.ts"

const codec = Schema.toCodecJson(NewGame)
const decode = Schema.decodeUnknownExit(codec)

const team = (roster: ReadonlyArray<number>) => ({ name: "Hawks", jersey: "white", roster })

const newGame = (roster: ReadonlyArray<number>) => ({
  name: "Hawks at Eagles",
  home: team(roster),
  away: team([1, 2, 3]),
  mode: "auto",
  level: "youth-stop",
})

describe("NewGame", () => {
  it("decodes a minimal valid payload", () => {
    expect(Exit.isSuccess(decode(newGame([7, 12, 99])))).toBe(true)
  })

  it("leaves thresholds and timing absent when omitted", () => {
    const decoded = Schema.decodeUnknownSync(codec)(newGame([7]))
    expect(decoded.thresholds).toBeUndefined()
    expect(decoded.timing).toBeUndefined()
  })

  it("rejects a roster jersey of 100", () => {
    expect(Exit.isFailure(decode(newGame([7, 100])))).toBe(true)
  })

  it("rejects a negative roster jersey", () => {
    expect(Exit.isFailure(decode(newGame([-1])))).toBe(true)
  })

  it("rejects a threshold above 100", () => {
    const withThresholds = { ...newGame([7]), thresholds: { ...DEFAULT_THRESHOLDS, scorer: 101 } }
    expect(Exit.isFailure(decode(withThresholds))).toBe(true)
  })
})

describe("Game", () => {
  const stored = {
    id: "g1",
    name: "Hawks at Eagles",
    home: team([7]),
    away: team([1]),
    mode: "review",
    level: "youth-stop",
    thresholds: DEFAULT_THRESHOLDS,
    timing: TIMING_PRESETS["youth-stop"],
    status: "created",
    failure: null,
    crop: null,
    source: { kind: "url", url: "https://example.test/a.mp4" },
    durationMs: null,
    createdAt: 1,
    counts: { clips: 0, classified: 0, events: 0, drafts: 0, needs: 0 },
  }
  const gameCodec = Schema.toCodecJson(Game)

  it("decodes a game stored before the GameSheet link existed", () => {
    const decoded = Schema.decodeUnknownSync(gameCodec)(stored)
    expect(decoded.gamesheet).toBeNull()
    expect(decoded.videoGameId).toBeNull()

    const gamesheet = { gameId: 5001, seasonId: 1001, surfaceId: "771", scheduledStart: "2026-11-14T19:30:00" }
    const linkedBeforeStarts = { ...stored, gamesheet: { gameId: 5001, seasonId: 1001, surfaceId: "771" } }
    expect(Schema.decodeUnknownSync(gameCodec)(linkedBeforeStarts).gamesheet?.scheduledStart).toBeNull()
    const encoded = Schema.encodeSync(gameCodec)({ ...decoded, gamesheet })
    expect(Schema.decodeUnknownSync(gameCodec)(encoded).gamesheet).toEqual(gamesheet)
  })
})

describe("Scoresheet", () => {
  const stored = {
    gamesheetGameId: 5001,
    seasonId: 1001,
    fetchedAt: 1,
    scheduledStart: null,
    periodMinutes: [20],
    home: { id: 1, title: "Owls", players: [{ id: 6004, number: 4, name: "Dana Okafor" }] },
    away: { id: 2, title: "Seals", players: [] },
    goals: [
      {
        key: "g1",
        team: "away",
        period: 1,
        clock: "19:50",
        scorerId: null,
        assistIds: [],
        powerPlay: false,
        shortHanded: false,
        emptyNet: false,
      },
    ],
    penalties: [],
  }

  it("decodes a snapshot stored before on-ice lists and positions existed", () => {
    const decoded = Schema.decodeUnknownSync(Schema.toCodecJson(Scoresheet))(stored)
    expect(decoded.goals[0]?.onIceFor).toEqual([])
    expect(decoded.goals[0]?.onIceAgainst).toEqual([])
    expect(decoded.home.players[0]?.position).toBeNull()
  })
})

describe("Crop", () => {
  const decodeCrop = Schema.decodeUnknownExit(Crop)

  it("accepts a one-pixel box at the origin", () => {
    expect(Exit.isSuccess(decodeCrop({ x: 0, y: 0, width: 1, height: 1 }))).toBe(true)
  })

  it.each([
    ["a zero width", { x: 0, y: 0, width: 0, height: 60 }],
    ["a zero height", { x: 0, y: 0, width: 400, height: 0 }],
    ["a negative x", { x: -1, y: 0, width: 400, height: 60 }],
  ])("rejects %s", (_, crop) => {
    expect(Exit.isFailure(decodeCrop(crop))).toBe(true)
  })
})

describe("TIMING_PRESETS", () => {
  it("holds the junior-pro preset", () => {
    expect(TIMING_PRESETS["junior-pro"]).toEqual({ periodMinutes: 20, intermissionMin: 8, ambiguousMin: 3 })
  })

  it("holds the youth presets", () => {
    expect(TIMING_PRESETS["youth-running"]).toEqual({ periodMinutes: 15, intermissionMin: 1, ambiguousMin: 0.5 })
    expect(TIMING_PRESETS["youth-stop"]).toEqual({ periodMinutes: 15, intermissionMin: 3, ambiguousMin: 1 })
  })
})

describe("DEFAULT_THRESHOLDS", () => {
  it("holds the documented defaults", () => {
    expect(DEFAULT_THRESHOLDS).toEqual({ autoSave: 80, draft: 40, period: 85, scorer: 70, assist: 50 })
  })
})
