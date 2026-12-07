/**
 * The three question routes. A question is planned by the injected `Planner`, answered from the games index and
 * the mirrored scoresheet rows, and remembered. An answer is scoped to games in the index: rows of any other game
 * are ignored. Index failures throw to the router, which answers 503; a planner or store failure never fails the
 * ask: the planner falls back to the default plan with every chip unsure, and a question that cannot be stored is
 * answered all the same.
 */
import { Answer, AskedQuestion, invalidInputFrom, Plan, type PlanOptions } from "@strix/contracts"
import { type AnswerGame, answerPlan } from "@strix/domain"
import { Option, Result, Schema } from "effect"
import type { Env } from "../env.ts"
import { errorResponse } from "../error-response.ts"
import { listGames } from "../games-index/games-index.ts"
import { readSheets } from "../games-index/sheet-index.ts"
import { logOutage, messageOf, routeOf } from "../logs.ts"
import { CHIPS, FALLBACK_PLAN, type Planned, type Planner } from "./planner.ts"

const NO_STORE = { "cache-control": "no-store" }
const RECENT = 20
const MAX_QUESTION = 300

export interface AskDeps {
  readonly planner: () => Promise<Planner>
}

const decodeAsk = Schema.decodeUnknownResult(
  Schema.fromJsonString(
    Schema.Struct({ text: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(MAX_QUESTION)) }),
  ),
  {
    errors: "all",
  },
)
const decodeGiven = Schema.decodeUnknownResult(
  Schema.fromJsonString(Schema.toCodecJson(Schema.Struct({ plan: Plan }))),
  {
    errors: "all",
  },
)
const PlanJson = Schema.fromJsonString(Schema.toCodecJson(Plan))
const encodePlan = Schema.encodeSync(PlanJson)
const decodePlan = Schema.decodeUnknownOption(PlanJson)
const encodeAnswer = Schema.encodeSync(Schema.toCodecJson(Answer))
const encodeAsked = Schema.encodeSync(Schema.toCodecJson(Schema.Array(AskedQuestion)))

const sorted = <T extends string | number>(values: Iterable<T>): ReadonlyArray<T> =>
  [...new Set(values)].toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))

const indexed = async (env: Env) => {
  const [allGames, sheets] = await Promise.all([listGames(env.DB), readSheets(env.DB)])
  const games = allGames.filter((game) => game.mode === "scoresheet")
  const ids = new Set(games.map((game) => game.id))
  const players = sheets.players.filter((player) => ids.has(player.gameId))
  const events = sheets.events.filter((event) => ids.has(event.gameId))
  const answerGames = games.map((game): AnswerGame => ({
    id: game.id,
    name: game.name,
    date: game.gamesheet?.scheduledStart ?? null,
    ready: game.status === "ready",
    hasVideo: game.source !== null,
  }))
  const options: PlanOptions = {
    teams: sorted(players.map((player) => player.teamTitle)),
    numbers: sorted(players.flatMap((player) => (player.number === null ? [] : [player.number]))),
    infractions: sorted(events.flatMap((event) => (event.label === null ? [] : [event.label]))),
  }
  return { answerGames, events, players, options }
}

type Index = Awaited<ReturnType<typeof indexed>>

const UNREADABLE = "Could not read the question. Set the chips below."

const answerFor = (
  index: Index,
  plan: Plan,
  unsure: ReadonlyArray<string>,
  lead: ReadonlyArray<string> = [],
): Answer => {
  const answered = answerPlan(plan, index.answerGames, index.events, index.players)
  return { plan, unsure, ...answered, notes: [...lead, ...answered.notes], options: index.options }
}

const answerJson = (answer: Answer): Response => Response.json(encodeAnswer(answer), { headers: NO_STORE })

interface PlannedAsk extends Planned {
  readonly lead: ReadonlyArray<string>
}

const planned = async (request: Request, deps: AskDeps, text: string, options: PlanOptions): Promise<PlannedAsk> => {
  try {
    return { ...(await (await deps.planner()).plan(text, options)), lead: [] }
  } catch (cause) {
    logOutage("planner-unavailable", routeOf(request.method, request.url), messageOf(cause))
    return { plan: FALLBACK_PLAN, unsure: CHIPS, lead: [UNREADABLE] }
  }
}

const remember = async (request: Request, env: Env, email: string, text: string, plan: Plan): Promise<void> => {
  try {
    await env.DB.prepare("INSERT INTO questions (id, text, plan, by, at) VALUES (?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), text, encodePlan(plan), email, Date.now())
      .run()
  } catch (cause) {
    logOutage("questions-unavailable", routeOf(request.method, request.url), messageOf(cause))
  }
}

export const askQuestion = async (request: Request, env: Env, email: string, deps: AskDeps): Promise<Response> => {
  const decoded = decodeAsk(await request.text())
  if (Result.isFailure(decoded)) return errorResponse(invalidInputFrom(decoded.failure.issue))
  const { text } = decoded.success
  const index = await indexed(env)
  const { plan, unsure, lead } = await planned(request, deps, text, index.options)
  const answer = answerFor(index, plan, unsure, lead)
  await remember(request, env, email, text, plan)
  return answerJson(answer)
}

export const answerGivenPlan = async (request: Request, env: Env): Promise<Response> => {
  const decoded = decodeGiven(await request.text())
  if (Result.isFailure(decoded)) return errorResponse(invalidInputFrom(decoded.failure.issue))
  return answerJson(answerFor(await indexed(env), decoded.success.plan, []))
}

interface QuestionRow {
  id: string
  text: string
  plan: string
  at: number
}

export const recentQuestions = async (env: Env): Promise<Response> => {
  const { results } = await env.DB.prepare(
    `SELECT id, text, plan, at FROM questions
     WHERE rowid IN (SELECT MAX(rowid) FROM questions GROUP BY text)
     ORDER BY at DESC, rowid DESC LIMIT ?`,
  )
    .bind(RECENT)
    .all<QuestionRow>()
  const asked = results.flatMap((row): ReadonlyArray<AskedQuestion> => {
    const plan = decodePlan(row.plan)
    return Option.isSome(plan) ? [{ ...row, plan: plan.value }] : []
  })
  return Response.json(encodeAsked(asked), { headers: NO_STORE })
}
