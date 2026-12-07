import { env } from "cloudflare:test"
import { afterEach, describe, expect, it, vi } from "vitest"
import detail from "../fixtures/gateway/game-5001.json"
import { gatewayFor } from "../src/gamesheet/gateway.ts"
import odd from "./fixtures/gateway-detail-odd.json"

const gateway = gatewayFor({
  ...env,
  FIXTURES: undefined,
  DATA_GATEWAY_URL: "https://gateway.example.test",
  DATA_GATEWAY_API_KEY: "k",
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("the data gateway client", () => {
  it("reads a game detail into a scoresheet", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(detail))
    const result = await gateway.gameDetail(5001)
    const [url, init] = fetchSpy.mock.calls[0] ?? []
    expect(url).toBe("https://gateway.example.test/games/5001/game-detail/v4")
    expect(new Headers(init?.headers).get("X-Gamesheet-Consumer-Apikey")).toBe("k")
    expect(result?.surfaceId).toBeNull()
    expect(result?.scoresheet.goals).toEqual([
      {
        key: "g1",
        team: "away",
        period: 1,
        clock: "19:50",
        scorerId: 7009,
        assistIds: [7014],
        powerPlay: false,
        shortHanded: false,
        emptyNet: false,
        onIceFor: [7009, 7014, 7031],
        onIceAgainst: [6004, 6010],
      },
    ])
    expect(result?.scoresheet.home.players[0]?.position).toBe("defence")
    expect(result?.scoresheet.home.players.at(-1)?.position).toBe("goalie")
    expect(result?.scoresheet.penalties).toEqual([
      { key: "p1", team: "home", period: 1, clock: "19:20", playerId: 6004, label: "Tripping", minutes: 2 },
    ])
  })

  it("keeps overtime, drops shootout rows and tolerates missing or null fields", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(odd))
    const result = await gateway.gameDetail(5003)
    const goals = result?.scoresheet.goals ?? []
    expect(goals.map((goal) => [goal.key, goal.team, goal.period, goal.scorerId])).toEqual([
      ["g1", "home", 1, null],
      ["g2", "away", 4, 7009],
    ])
    expect(goals[0]).toMatchObject({ onIceFor: [6004, 6010], onIceAgainst: [] })
    expect(result?.scoresheet.home.players).toMatchObject([{ position: null }])
    expect(goals.some((goal) => goal.clock === "04:44")).toBe(false)
    expect(result?.scoresheet.penalties).toEqual([
      { key: "p1", team: "home", period: 2, clock: "10:00", playerId: null, label: "Hooking", minutes: 2 },
      { key: "p2", team: "away", period: 2, clock: "05:00", playerId: 7009, label: null, minutes: null },
      { key: "p3", team: "home", period: 4, clock: "03:00", playerId: 6004, label: "Roughing", minutes: 2 },
    ])
    expect(result?.scoresheet.scheduledStart).toBe("2026-11-16T18:00:00")
    expect(result?.scoresheet.periodMinutes).toEqual([20, 20, 20, 5])
    expect(result?.surfaceId).toBe("880")
  })

  it("answers undefined for a game the gateway does not have", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 404 }))
    expect(await gateway.gameDetail(5999)).toBeUndefined()
    fetchSpy.mockResolvedValue(Response.json({ status: "error", data: null }))
    expect(await gateway.gameDetail(5999)).toBeUndefined()
  })
})
