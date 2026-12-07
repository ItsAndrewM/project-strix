import { describe, expect, it } from "vitest"
import { answerPlan } from "../src/index.ts"
import type { AnswerGame, EventLike, PlanLike, PlayerLike } from "../src/index.ts"

const games: ReadonlyArray<AnswerGame> = [
  { id: "g1", name: "Foxes v Owls", date: "2026-10-01T19:00:00Z", ready: true, hasVideo: true },
  { id: "g2", name: "Owls v Foxes", date: "2026-10-08T19:00:00Z", ready: false, hasVideo: true },
  { id: "g3", name: "Foxes v Wolves", date: "2026-10-15T19:00:00Z", ready: true, hasVideo: false },
  { id: "g4", name: "Not imported", date: "2026-10-20T19:00:00Z", ready: true, hasVideo: true },
  { id: "g5", name: "Undated", date: null, ready: true, hasVideo: true },
]

const player = (
  gameId: string,
  team: "home" | "away",
  teamTitle: string,
  playerId: number,
  number: number,
): PlayerLike => ({
  gameId,
  team,
  teamTitle,
  playerId,
  number,
  name: `Player ${playerId}`,
})

const players: ReadonlyArray<PlayerLike> = [
  player("g1", "home", "Foxes", 1, 9),
  player("g1", "home", "Foxes", 2, 7),
  player("g1", "away", "Owls", 3, 9),
  player("g1", "away", "Owls", 4, 5),
  player("g2", "home", "Owls", 13, 9),
  player("g2", "away", "Foxes", 11, 9),
  player("g2", "away", "Foxes", 12, 7),
  player("g3", "home", "Foxes", 21, 9),
  player("g3", "home", "Foxes", 22, 7),
  player("g3", "away", "Wolves", 23, 3),
  player("g5", "home", "Foxes", 31, 9),
  { ...player("g5", "away", "Owls", 32, 1), number: null },
]

const event = (over: Partial<EventLike> & Pick<EventLike, "gameId" | "key" | "kind" | "team">): EventLike => ({
  period: 1,
  clock: "10:00",
  playerId: null,
  assistIds: [],
  onIceFor: [],
  onIceAgainst: [],
  powerPlay: false,
  shortHanded: false,
  emptyNet: false,
  label: null,
  minutes: null,
  videoMs: null,
  precisionMs: null,
  clipIndex: null,
  placed: "none",
  ...over,
})

const events: ReadonlyArray<EventLike> = [
  event({
    gameId: "g1",
    key: "a",
    kind: "goal",
    team: "home",
    period: 1,
    clock: "15:00",
    playerId: 1,
    assistIds: [2],
    onIceFor: [1, 2],
    onIceAgainst: [4],
  }),
  event({
    gameId: "g1",
    key: "b",
    kind: "goal",
    team: "away",
    period: 2,
    clock: "10:00",
    playerId: 3,
    powerPlay: true,
    onIceFor: [3],
    onIceAgainst: [1],
  }),
  event({
    gameId: "g1",
    key: "c",
    kind: "penalty",
    team: "home",
    period: 2,
    clock: "05:00",
    playerId: 2,
    label: "Tripping",
    minutes: 2,
  }),
  event({
    gameId: "g2",
    key: "d",
    kind: "goal",
    team: "away",
    period: 3,
    clock: "02:00",
    playerId: 11,
    assistIds: [12, 13],
    shortHanded: true,
  }),
  event({
    gameId: "g2",
    key: "e",
    kind: "goal",
    team: "away",
    period: 3,
    clock: "01:00",
    playerId: null,
    emptyNet: true,
  }),
  event({ gameId: "g2", key: "f", kind: "penalty", team: "away", period: 1, clock: "08:00", playerId: 12 }),
  event({
    gameId: "g3",
    key: "g",
    kind: "goal",
    team: "home",
    period: 4,
    clock: "03:00",
    playerId: 21,
    assistIds: [22],
  }),
  event({
    gameId: "g3",
    key: "h",
    kind: "goal",
    team: "home",
    period: 3,
    clock: "09:00",
    playerId: 22,
    assistIds: [21],
  }),
  event({
    gameId: "g3",
    key: "i",
    kind: "penalty",
    team: "away",
    period: 2,
    clock: "12:00",
    playerId: 23,
    label: "Hooking",
    minutes: 2,
  }),
  event({ gameId: "g4", key: "j", kind: "goal", team: "home", playerId: 99 }),
  event({ gameId: "g5", key: "k", kind: "goal", team: "home", playerId: 31, onIceFor: [31] }),
]

const base: PlanLike = {
  event: "goals",
  playerNumber: null,
  team: null,
  lastGames: null,
  period: null,
  strength: null,
  infraction: null,
}

interface Case {
  readonly name: string
  readonly plan: Partial<PlanLike>
  readonly texts: ReadonlyArray<string>
  readonly gamesInScope: number
  readonly notes: ReadonlyArray<string>
}

const twoTeams = "#9 is worn on 2 teams. Pick a team."
const stillProcessing = "Owls v Foxes: still processing"
const noVideo = "Foxes v Wolves: no video yet"

describe("answers a plan from the mirrored scoresheets", () => {
  it.each<Case>([
    {
      name: "goals by a number and team",
      plan: { playerNumber: 9, team: "Foxes" },
      texts: ["#9 from #7", "#9 from #7, #9 (SH)", "#9 from #7", "#9"],
      gamesInScope: 4,
      notes: [stillProcessing, noVideo],
    },
    {
      name: "goals by a number and team in the last game",
      plan: { playerNumber: 9, team: "Foxes", lastGames: 1 },
      texts: ["#9 from #7"],
      gamesInScope: 1,
      notes: [noVideo],
    },
    {
      name: "goals in period 3",
      plan: { playerNumber: 9, team: "Foxes", period: 3 },
      texts: ["#9 from #7, #9 (SH)"],
      gamesInScope: 4,
      notes: [stillProcessing, noVideo],
    },
    {
      name: "goals in overtime",
      plan: { team: "Foxes", period: 4 },
      texts: ["#9 from #7"],
      gamesInScope: 4,
      notes: [stillProcessing, noVideo],
    },
    {
      name: "power-play goals by a team",
      plan: { team: "Owls", strength: "power_play" },
      texts: ["#9 (PP)"],
      gamesInScope: 3,
      notes: [stillProcessing],
    },
    {
      name: "assists by a player",
      plan: { event: "assists", playerNumber: 7, team: "Foxes" },
      texts: ["#9 from #7", "#9 from #7, #9 (SH)", "#9 from #7"],
      gamesInScope: 3,
      notes: [stillProcessing, noVideo],
    },
    {
      name: "points by a player count a goal and an assist in the same game once each",
      plan: { event: "points", playerNumber: 7, team: "Foxes" },
      texts: ["#7 from #9", "#9 from #7", "#9 from #7, #9 (SH)", "#9 from #7"],
      gamesInScope: 3,
      notes: [stillProcessing, noVideo],
    },
    {
      name: "penalties against a team",
      plan: { event: "penalties", team: " foxes " },
      texts: ["#7", "#7, Tripping, 2 min"],
      gamesInScope: 4,
      notes: [stillProcessing, noVideo],
    },
    {
      name: "penalties for an infraction, ignoring case",
      plan: { event: "penalties", infraction: "tripping" },
      texts: ["#7, Tripping, 2 min"],
      gamesInScope: 4,
      notes: [stillProcessing, noVideo],
    },
    {
      name: "goals scored while a player is on the ice",
      plan: { event: "on_ice_for", playerNumber: 9, team: "Foxes" },
      texts: ["#9 from #7", "#9"],
      gamesInScope: 4,
      notes: [stillProcessing, noVideo],
    },
    {
      name: "goals against while a player is on the ice",
      plan: { event: "on_ice_against", playerNumber: 9, team: "Foxes" },
      texts: ["#9 (PP)"],
      gamesInScope: 4,
      notes: [stillProcessing, noVideo],
    },
    {
      name: "a number worn on two teams answers for both and says so",
      plan: { playerNumber: 9 },
      texts: ["#9 from #7", "#9 from #7, #9 (SH)", "#9 from #7", "#9 (PP)", "#9"],
      gamesInScope: 4,
      notes: [twoTeams, stillProcessing, noVideo],
    },
    {
      name: "assists with no player asks for a player",
      plan: { event: "assists" },
      texts: [],
      gamesInScope: 4,
      notes: ["Pick a player for this question.", stillProcessing, noVideo],
    },
    {
      name: "team goals include a goal with no scorer",
      plan: { team: "Foxes" },
      texts: ["#7 from #9", "#9 from #7", "#9 from #7, #9 (SH)", "Unknown player (EN)", "#9 from #7", "#9"],
      gamesInScope: 4,
      notes: [stillProcessing, noVideo],
    },
  ])("$name", ({ plan, texts, gamesInScope, notes }) => {
    const answer = answerPlan({ ...base, ...plan }, games, events, players)
    expect(answer.rows.map((row) => row.text)).toEqual(texts)
    expect(answer.count).toBe(texts.length)
    expect(answer.gamesInScope).toBe(gamesInScope)
    expect(answer.notes).toEqual(notes)
  })

  it("describes each row with its game, team and placement", () => {
    const [row] = answerPlan({ ...base, team: "Owls", strength: "power_play" }, games, events, players).rows
    expect(row).toEqual({
      gameId: "g1",
      gameName: "Foxes v Owls",
      date: "2026-10-01T19:00:00Z",
      period: 2,
      clock: "10:00",
      team: "Owls",
      text: "#9 (PP)",
      videoMs: null,
      precisionMs: null,
      clipIndex: null,
      placed: "none",
    })
  })
})
