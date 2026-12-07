/**
 * The fixture planner needs no model: keywords in the question choose the event, the first number worn in the index
 * is the player, a team named in the question is the team, and `last N` is the games. It marks nothing unsure and
 * never produces a plan the real planner could not.
 */
import type { Plan, PlanEvent } from "@strix/contracts"
import { MAX_GAMES, type Planner } from "./planner.ts"

const EVENT_WORDS: ReadonlyArray<readonly [string, PlanEvent]> = [
  ["assists", "assists"],
  ["points", "points"],
  ["penalt", "penalties"],
  ["on the ice", "on_ice_for"],
  ["goals", "goals"],
]

const LAST_GAMES = /last (\d+)/
const NUMBER = /#?(\d{1,2})/

const eventOf = (text: string): PlanEvent => EVENT_WORDS.find(([word]) => text.includes(word))?.[1] ?? "goals"

export const fixturePlanner = (): Planner => ({
  plan: async (text, options) => {
    const lower = text.toLowerCase()
    const games = Number(LAST_GAMES.exec(lower)?.[1])
    const player = Number(NUMBER.exec(lower.replace(LAST_GAMES, ""))?.[1])
    const plan: Plan = {
      event: eventOf(lower),
      playerNumber: options.numbers.includes(player) ? player : null,
      team: options.teams.find((team) => lower.includes(team.toLowerCase())) ?? null,
      lastGames: Number.isInteger(games) && games >= 1 && games <= MAX_GAMES ? games : null,
      period: null,
      strength: null,
      infraction: null,
    }
    return { plan, unsure: [] }
  },
})
