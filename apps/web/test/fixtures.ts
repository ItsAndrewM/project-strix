import type { Clip, GameEvent, PlacedScoresheet } from "@strix/contracts"

export const CLIP_MS = 25_000

export const clip = (index: number, state: Clip["state"]): Clip => ({
  index,
  startMs: index * CLIP_MS,
  durationMs: CLIP_MS,
  renditions: ["model-480", "view"],
  state,
  stateConfidence: state === null ? null : 90,
  classification: state === null ? "pending" : "done",
})

export const event = (
  id: string,
  type: GameEvent["type"],
  clipIndex: number,
  status: GameEvent["status"],
): GameEvent => ({
  id,
  type,
  team: "home",
  teamConfidence: 90,
  videoMs: clipIndex * CLIP_MS + 5_000,
  precisionMs: 2_000,
  clipIndex,
  confidence: 90,
  status,
  needs: [],
  period: 1,
  clock: null,
  attrs: { scorer: null, scorerConfidence: null, assists: [] },
  createdAt: 0,
})

export const placedScoresheet: PlacedScoresheet = {
  scoresheet: {
    gamesheetGameId: 5001,
    seasonId: 1001,
    fetchedAt: 0,
    scheduledStart: "2026-12-06T18:00:00",
    periodMinutes: [20, 20, 20],
    home: { id: 1, title: "Ridge Owls", players: [{ id: 6004, number: 4, name: "Dana Okafor", position: "defence" }] },
    away: { id: 2, title: "Harbour Seals", players: [{ id: 7009, number: 9, name: "Sam Reyes", position: "forward" }] },
    goals: [
      {
        key: "g1",
        team: "away",
        period: 1,
        clock: "19:50",
        scorerId: 7009,
        assistIds: [],
        powerPlay: false,
        shortHanded: false,
        emptyNet: false,
        onIceFor: [],
        onIceAgainst: [],
      },
    ],
    penalties: [{ key: "p1", team: "home", period: 1, clock: "19:20", playerId: 6004, label: "Tripping", minutes: 2 }],
  },
  placements: {
    g1: { placed: "anchor", videoMs: 100_000, precisionMs: 30_000, clipIndex: 4 },
    p1: { placed: "none", videoMs: null, precisionMs: null, clipIndex: null },
  },
}
