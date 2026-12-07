import { type Game, type NewImport, type SeasonGamesPage } from "@strix/contracts"
import { env } from "cloudflare:test"
import { beforeAll, beforeEach, describe, expect, it } from "vitest"
import type { Caller } from "../src/access.ts"
import { routeApi } from "../src/api-router.ts"
import type { Env } from "../src/env.ts"
import { listGames } from "../src/games-index/games-index.ts"
import { applySchema, clearGames } from "./games.ts"

const ORIGIN = "https://strix.example.test"
const andrew: Caller = { kind: "user", email: "andrew@example.test" }

const IMPORT_5001: NewImport = {
  gamesheetGameId: 5001,
  homeJersey: "white",
  awayJersey: "red",
  level: "junior-pro",
}

const importGame = (body: NewImport, environment: Env = env) =>
  routeApi(
    new Request(`${ORIGIN}/api/imports`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    andrew,
    environment,
  )

const season = async (environment: Env = env): Promise<SeasonGamesPage> =>
  (await routeApi(new Request(`${ORIGIN}/api/seasons/1001/games`), andrew, environment)).json()

beforeAll(async () => {
  await applySchema(env.DB)
})

beforeEach(async () => {
  await clearGames(env.DB)
})

describe("GET /api/seasons/:id/games", () => {
  it("lists a season's games with surface, link and in-Strix mark", async () => {
    const imported: Game = await (await importGame(IMPORT_5001)).json()
    const page = await season()
    expect(page.surfaces).toBe("ok")
    expect(page.nextOffset).toBeNull()
    const first = page.games.find((game) => game.gamesheetGameId === 5001)
    const second = page.games.find((game) => game.gamesheetGameId === 5002)
    expect(first).toMatchObject({
      homeScore: 0,
      awayScore: 1,
      surfaceId: "771",
      livebarnUrl: "https://livebarn.com/en/video/771/2026-11-14/19:30",
      strixGameId: imported.id,
    })
    expect(second).toMatchObject({ surfaceId: null, livebarnUrl: null, strixGameId: null })
  })

  it("still lists the season when surfaces are unavailable", async () => {
    const page = await season({ ...env, FIXTURES_NO_SURFACES: "1" })
    expect(page.surfaces).toBe("unavailable")
    expect(page.games).toHaveLength(2)
    expect(page.games.every((game) => game.surfaceId === null)).toBe(true)
  })
})

describe("POST /api/imports", () => {
  it("imports a game in scoresheet mode with its rosters and surface", async () => {
    const response = await importGame(IMPORT_5001)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      mode: "scoresheet",
      name: "Harbour Seals at Ridge Owls, 2026-11-14",
      home: { name: "Ridge Owls", jersey: "white", roster: [4, 10, 30] },
      away: { name: "Harbour Seals", jersey: "red", roster: [9, 14, 31] },
      gamesheet: { gameId: 5001, seasonId: 1001, surfaceId: "771", scheduledStart: "2026-11-14T19:30:00" },
      videoGameId: null,
    })
    expect(await listGames(env.DB)).toHaveLength(1)
  })

  it("returns the first game when the same game is imported again", async () => {
    const first: Game = await (await importGame(IMPORT_5001)).json()
    const second: Game = await (await importGame(IMPORT_5001)).json()
    expect(second.id).toBe(first.id)
    expect(await listGames(env.DB)).toHaveLength(1)
  })

  it("answers not found for a game the gateway does not have", async () => {
    const response = await importGame({ ...IMPORT_5001, gamesheetGameId: 5002 })
    expect(response.status).toBe(404)
  })
})
