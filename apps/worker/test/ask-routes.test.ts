import { type Answer, type AskedQuestion, ClefResponse, type NewImport, type Plan } from "@strix/contracts"
import { env } from "cloudflare:test"
import { Schema } from "effect"
import { beforeAll, beforeEach, describe, expect, it } from "vitest"
import planGoals from "../fixtures/answers/plan-goals.json"
import type { Caller } from "../src/access.ts"
import { routeApi } from "../src/api-router.ts"
import { answerGivenPlan, askQuestion, recentQuestions } from "../src/ask/ask-routes.ts"
import { clefPlanner } from "../src/ask/planner.ts"
import type { Clef } from "../src/classify/clef.ts"
import { applySchema, clearGames } from "./games.ts"

const ORIGIN = "https://strix.example.test"
const EMAIL = "andrew@example.test"
const andrew: Caller = { kind: "user", email: EMAIL }

const recorded = Schema.decodeUnknownSync(ClefResponse)(planGoals)

const clefAnswering = (response: ClefResponse): Clef => ({ run: async () => response })
const clefFailing: Clef = { run: () => Promise.reject(new Error("clef is down")) }

const post = (path: string, body: NewImport | Plan | { readonly text: string } | { readonly plan: Plan }): Request =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })

const ask = async (clef: Clef, text = "How many goals has number 9 scored?") => {
  const response = await askQuestion(post("/api/questions", { text }), env, EMAIL, { planner: clefPlanner(clef) })
  const answer: Answer = await response.clone().json()
  return { response, answer }
}

const importGame = (): Promise<Response> =>
  routeApi(
    post("/api/imports", { gamesheetGameId: 5001, homeJersey: "white", awayJersey: "red", level: "junior-pro" }),
    andrew,
    env,
  )

beforeAll(async () => {
  await applySchema(env.DB)
})

beforeEach(async () => {
  await clearGames(env.DB)
  await importGame()
})

describe("asking a question", () => {
  it("reads a recorded Clef answer into a plan and answers it", async () => {
    const { response, answer } = await ask(clefAnswering(recorded))
    expect(response.status).toBe(200)
    expect(answer.plan).toEqual({
      event: "goals",
      playerNumber: 9,
      team: null,
      lastGames: 3,
      period: null,
      strength: null,
      infraction: null,
    })
    expect(answer.unsure).toEqual(["games"])
    expect(answer.count).toBe(1)
    expect(answer.rows[0]?.text).toBe("#9 from #14")
    expect(answer.options).toEqual({
      teams: ["Harbour Seals", "Ridge Owls"],
      numbers: [4, 9, 10, 14, 30, 31],
      infractions: ["Tripping"],
    })
  })

  it("drops a choice that was not offered", async () => {
    const { answer } = await ask(
      clefAnswering({
        ...recorded,
        answers: {
          ...recorded.answers,
          player: { type: "choice", choice: "42", probabilities: { "42": 0.99 }, confidence: 0.99 },
        },
      }),
    )
    expect(answer.plan.playerNumber).toBeNull()
    expect(answer.unsure).toContain("player")
  })

  it("still answers when the planner fails", async () => {
    const { response, answer } = await ask(clefFailing)
    expect(response.status).toBe(200)
    expect(answer.plan).toEqual({
      event: "goals",
      playerNumber: null,
      team: null,
      lastGames: null,
      period: null,
      strength: null,
      infraction: null,
    })
    expect(answer.unsure).toEqual(["event", "player", "team", "games", "period", "strength", "infraction"])
  })
})

describe("asked questions", () => {
  it("are listed newest first and answering a plan stores nothing", async () => {
    await ask(clefAnswering(recorded), "first question")
    await ask(clefAnswering(recorded), "second question")
    const plan: Plan = {
      event: "penalties",
      playerNumber: null,
      team: null,
      lastGames: null,
      period: null,
      strength: null,
      infraction: null,
    }
    const answered = await answerGivenPlan(post("/api/answers", { plan }), env)
    expect(answered.status).toBe(200)
    const given: Answer = await answered.json()
    expect(given.count).toBe(1)

    const listed: ReadonlyArray<AskedQuestion> = await (await recentQuestions(env)).json()
    expect(listed.map(({ text, by }) => ({ text, by }))).toEqual([
      { text: "second question", by: EMAIL },
      { text: "first question", by: EMAIL },
    ])
  })
})
