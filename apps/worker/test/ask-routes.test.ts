import { type Answer, type AskedQuestion, ClefResponse, type NewImport, type Plan } from "@strix/contracts"
import { env } from "cloudflare:test"
import { Schema } from "effect"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import planGoals from "../fixtures/answers/plan-goals.json"
import type { Caller } from "../src/access.ts"
import { routeApi } from "../src/api-router.ts"
import { answerGivenPlan, askQuestion, recentQuestions } from "../src/ask/ask-routes.ts"
import { clefPlanner, type Planner } from "../src/ask/planner.ts"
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

const plannerOver = (clef: Clef) => async (): Promise<Planner> => clefPlanner(clef)

const ask = async (planner: () => Promise<Planner>, text = "How many goals has number 9 scored?") => {
  const response = await askQuestion(post("/api/questions", { text }), env, EMAIL, { planner })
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
    const { response, answer } = await ask(
      plannerOver(clefAnswering(recorded)),
      "  How many goals has number 9 scored?  ",
    )
    expect(response.status).toBe(200)
    expect(answer.plan).toEqual({
      event: "goals",
      playerNumber: 9,
      team: "Harbour Seals",
      lastGames: 3,
      period: null,
      strength: null,
      infraction: null,
    })
    expect(answer.unsure).toEqual(["games"])
    expect(answer.count).toBe(1)
    expect(answer.rows[0]?.text).toBe("#9 from #14")
    expect(answer.rows[0]?.date).toBe("2026-11-14T19:30:00")
    const stored = await env.DB.prepare("SELECT text FROM questions").all<{ text: string }>()
    expect(stored.results.map(({ text }) => text)).toEqual(["How many goals has number 9 scored?"])
    expect(answer.options).toEqual({
      teams: ["Harbour Seals", "Ridge Owls"],
      numbers: [4, 9, 10, 14, 30, 31],
      infractions: ["Tripping"],
    })
  })

  it("drops a choice that was not offered", async () => {
    const { answer } = await ask(
      plannerOver(
        clefAnswering({
          ...recorded,
          answers: {
            ...recorded.answers,
            player: { type: "choice", choice: "42", probabilities: { "42": 0.99 }, confidence: 0.99 },
          },
        }),
      ),
    )
    expect(answer.plan.playerNumber).toBeNull()
    expect(answer.unsure).toContain("player")
  })

  it("still answers when the planner or the store fails", async () => {
    const fallback = {
      event: "goals",
      playerNumber: null,
      team: null,
      lastGames: null,
      period: null,
      strength: null,
      infraction: null,
    }
    const everyChip = ["event", "player", "team", "games", "period", "strength", "infraction"]
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const unbuildable = (): Promise<Planner> => Promise.reject(new Error("clef binding is missing"))
    for (const planner of [plannerOver(clefFailing), unbuildable]) {
      const { response, answer } = await ask(planner)
      expect(response.status).toBe(200)
      expect(answer.plan).toEqual(fallback)
      expect(answer.unsure).toEqual(everyChip)
      expect(answer.notes[0]).toBe("Could not read the question. Set the chips below.")
    }
    expect(logged.mock.calls.filter(([entry]) => entry.event === "planner-unavailable")).toHaveLength(2)

    await env.DB.exec("ALTER TABLE questions RENAME TO questions_away")
    try {
      const { response, answer } = await ask(plannerOver(clefAnswering(recorded)))
      expect(response.status).toBe(200)
      expect(answer.count).toBe(1)
      expect(logged.mock.calls.some(([entry]) => entry.event === "questions-unavailable")).toBe(true)
    } finally {
      await env.DB.exec("ALTER TABLE questions_away RENAME TO questions")
      logged.mockRestore()
    }
  })
})

describe("a question that cannot be asked", () => {
  it.for([
    ["only spaces", "   "],
    ["over 300 characters", "g".repeat(301)],
  ])("is refused when it is %s", async ([, text]) => {
    const { response } = await ask(plannerOver(clefAnswering(recorded)), text)
    expect(response.status).toBe(400)
  })
})

describe("asked questions", () => {
  it("are listed newest first and answering a plan stores nothing", async () => {
    await ask(plannerOver(clefAnswering(recorded)), "first question")
    await ask(plannerOver(clefAnswering(recorded)), "second question")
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

    await env.DB.prepare("INSERT INTO questions (id, text, plan, by, at) VALUES (?, ?, ?, ?, ?)")
      .bind("stale", "stale question", '{"event":"retired"}', EMAIL, Date.now() + 60_000)
      .run()

    const listed: ReadonlyArray<AskedQuestion> = await (await recentQuestions(env)).json()
    expect(listed.map(({ text }) => text)).toEqual(["second question", "first question"])
    expect(listed.every((question) => !("by" in question))).toBe(true)
    const stored = await env.DB.prepare("SELECT by FROM questions WHERE text = ?")
      .bind("first question")
      .all<{ by: string }>()
    expect(stored.results).toEqual([{ by: EMAIL }])
  })

  it("lists a repeated question once, at its newest position", async () => {
    await ask(plannerOver(clefAnswering(recorded)), "first question")
    await ask(plannerOver(clefAnswering(recorded)), "second question")
    await ask(plannerOver(clefAnswering(recorded)), "first question")

    const listed: ReadonlyArray<AskedQuestion> = await (await recentQuestions(env)).json()
    expect(listed.map(({ text }) => text)).toEqual(["first question", "second question"])
  })
})
