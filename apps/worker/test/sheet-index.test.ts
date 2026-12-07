import type { Clip, Game, PlacedScoresheet } from "@strix/contracts"
import { WINDOW_MS } from "@strix/domain"
import { env, runInDurableObject } from "cloudflare:test"
import { beforeAll, beforeEach, describe, expect, it } from "vitest"
import { publisherFor } from "../src/game/publish.ts"
import { refreshScoresheet } from "../src/game/scoresheet.ts"
import { readSheets } from "../src/games-index/sheet-index.ts"
import type { Gateway } from "../src/gamesheet/gateway.ts"
import { GOAL } from "./answers.ts"
import { applySchema, asDev, clearGames } from "./games.ts"

const clip: Clip = {
  index: 0,
  startMs: 0,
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

beforeAll(async () => {
  await applySchema(env.DB)
})

beforeEach(async () => {
  await clearGames(env.DB)
})

describe("the scoresheet mirrored in D1", () => {
  it("an imported game's events and players are mirrored", async () => {
    const { id } = await imported()
    const { events, players } = await readSheets(env.DB)

    expect(events).toEqual([
      {
        gameId: id,
        kind: "goal",
        key: "g1",
        team: "away",
        period: 1,
        clock: "19:50",
        playerId: 7009,
        assistIds: [7014],
        onIceFor: [7009, 7014, 7031],
        onIceAgainst: [6004, 6010],
        powerPlay: false,
        shortHanded: false,
        emptyNet: false,
        label: null,
        minutes: null,
        videoMs: null,
        precisionMs: null,
        clipIndex: null,
        placed: "none",
      },
      {
        gameId: id,
        kind: "penalty",
        key: "p1",
        team: "home",
        period: 1,
        clock: "19:20",
        playerId: 6004,
        assistIds: [],
        onIceFor: [],
        onIceAgainst: [],
        powerPlay: false,
        shortHanded: false,
        emptyNet: false,
        label: "Tripping",
        minutes: 2,
        videoMs: null,
        precisionMs: null,
        clipIndex: null,
        placed: "none",
      },
    ])
    expect(players.map(({ team, teamTitle, playerId, number }) => ({ team, teamTitle, playerId, number }))).toEqual([
      { team: "home", teamTitle: "Ridge Owls", playerId: 6004, number: 4 },
      { team: "home", teamTitle: "Ridge Owls", playerId: 6010, number: 10 },
      { team: "home", teamTitle: "Ridge Owls", playerId: 6030, number: 30 },
      { team: "away", teamTitle: "Harbour Seals", playerId: 7009, number: 9 },
      { team: "away", teamTitle: "Harbour Seals", playerId: 7014, number: 14 },
      { team: "away", teamTitle: "Harbour Seals", playerId: 7031, number: 31 },
    ])
  })

  it("a refresh replaces the game's rows", async () => {
    const { id } = await imported()
    const first: PlacedScoresheet = await (await asDev(`/api/games/${id}/scoresheet`)).json()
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

    await runInDurableObject(env.GAME.getByName(id), (_instance, state) =>
      refreshScoresheet({ sql: state.storage.sql, publish: publisherFor(state, env.DB, () => undefined) }, gateway),
    )

    const { events, players } = await readSheets(env.DB)
    expect(events.map(({ kind, key }) => `${kind}:${key}`)).toEqual(["goal:g1", "goal:g2", "penalty:p1"])
    expect(players).toHaveLength(6)
  })

  it("a placement reaches the index", async () => {
    const { id } = await imported()
    const game = env.GAME.getByName(id)
    await game.clipReady(clip)
    await game.answerReady(0, 1, 0, GOAL)

    const goal = (await readSheets(env.DB)).events.find((event) => event.key === "g1")
    expect(goal).toMatchObject({ placed: "anchor", videoMs: 0, clipIndex: 0 })
  })
})
