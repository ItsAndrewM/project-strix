import type { Clip, Game, PlacedScoresheet } from "@strix/contracts"
import { STEP_MS, WINDOW_MS } from "@strix/domain"
import { env, runInDurableObject } from "cloudflare:test"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { refreshScoresheet } from "../src/game/scoresheet.ts"
import { readGame } from "../src/game/store.ts"
import type { Gateway } from "../src/gamesheet/gateway.ts"
import { GOAL } from "./answers.ts"
import { applySchema, asDev, clearGames } from "./games.ts"

const clip: Clip = {
  index: 20,
  startMs: 20 * STEP_MS,
  durationMs: WINDOW_MS,
  renditions: ["model-480", "model-720", "view"],
  state: null,
  stateConfidence: null,
  classification: "pending",
}

const imported = async (): Promise<Game> => {
  const response = await asDev("/api/imports", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ gamesheetGameId: 5001, homeJersey: "white", awayJersey: "red", level: "junior-pro" }),
  })
  expect(response.status).toBe(200)
  return response.json()
}

const scoresheetOf = async (id: string): Promise<PlacedScoresheet> => {
  const response = await asDev(`/api/games/${id}/scoresheet`)
  expect(response.status).toBe(200)
  return response.json()
}

beforeAll(async () => {
  await applySchema(env.DB)
})

beforeEach(async () => {
  await clearGames(env.DB)
})

describe("a game imported in scoresheet mode", () => {
  it("an imported game lists no events and places its scoresheet once clips are classified", async () => {
    const { id } = await imported()
    expect((await scoresheetOf(id)).placements["g1"]).toEqual({
      placed: "none",
      videoMs: null,
      precisionMs: null,
      clipIndex: null,
    })

    const game = env.GAME.getByName(id)
    await game.clipReady(clip)
    await game.answerReady(20, 1, 0, GOAL)

    expect((await scoresheetOf(id)).placements["g1"]).toEqual({
      placed: "anchor",
      videoMs: 500_000,
      precisionMs: 30_000,
      clipIndex: 20,
    })
    expect(await (await asDev(`/api/games/${id}/events`)).json()).toEqual([])
    expect(await (await asDev(`/api/games/${id}`)).json()).toMatchObject({ counts: { events: 2 } })
  })

  it("refresh stores a new snapshot and reads return the newest", async () => {
    const { id } = await imported()
    const first = await scoresheetOf(id)
    const secondGoal = { ...first.scoresheet.goals[0]!, key: "g2", clock: "05:00" }
    const gateway: Gateway = {
      seasonGames: () => Promise.reject(new Error("not used")),
      gameDetail: async () => ({
        scoresheet: {
          ...first.scoresheet,
          fetchedAt: first.scoresheet.fetchedAt + 1,
          goals: [...first.scoresheet.goals, secondGoal],
        },
        surfaceId: null,
      }),
    }

    const refreshed = await runInDurableObject(env.GAME.getByName(id), (_instance, state) =>
      refreshScoresheet({ sql: state.storage.sql, publish: async () => undefined }, gateway),
    )

    expect(refreshed.scoresheet.goals).toHaveLength(2)
    expect((await scoresheetOf(id)).scoresheet.goals).toHaveLength(2)
    const rows = await runInDurableObject(
      env.GAME.getByName(id),
      (_instance, state) => state.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM scoresheets").one().n,
    )
    expect(rows).toBe(2)
    const storedEvents = await runInDurableObject(
      env.GAME.getByName(id),
      (_instance, state) => readGame(state.storage.sql)?.counts.events,
    )
    expect(storedEvents).toBe(3)
  })

  it("refresh answers service unavailable when the gateway fails and stores nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    const { id } = await imported()
    const gateway: Gateway = {
      seasonGames: () => Promise.reject(new Error("not used")),
      gameDetail: () => Promise.reject(new Error("gateway down")),
    }

    await expect(
      runInDurableObject(env.GAME.getByName(id), (_instance, state) =>
        refreshScoresheet({ sql: state.storage.sql, publish: async () => undefined }, gateway),
      ),
    ).rejects.toMatchObject({ _tag: "ServiceUnavailable" })
    const rows = await runInDurableObject(
      env.GAME.getByName(id),
      (_instance, state) => state.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM scoresheets").one().n,
    )
    expect(rows).toBe(1)
  })
})
