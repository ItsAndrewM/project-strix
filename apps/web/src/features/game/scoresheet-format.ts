import type { Placement, PlacedScoresheet, SheetGoal, SheetPenalty, SheetTeam } from "@strix/contracts"
import { clockSeconds } from "@strix/domain"

export type ScoresheetEntry =
  | { readonly kind: "goal"; readonly goal: SheetGoal }
  | { readonly kind: "penalty"; readonly penalty: SheetPenalty }

const OVERTIME_FROM = 4

export const periodLabel = (period: number) => (period >= OVERTIME_FROM ? "OT" : `P${period}`)

export const playerLabel = (team: SheetTeam, id: number | null) => {
  const player = id === null ? undefined : team.players.find((candidate) => candidate.id === id)
  if (player === undefined) return "Unknown player"
  return player.number === null ? player.name : `#${player.number} ${player.name}`
}

export const placementLabel = ({ placed, precisionMs }: Placement) => {
  if (placed === "none" || precisionMs === null) return "Not placed"
  if (placed === "entry") return "within 1 min"
  const seconds = Math.round(precisionMs / 1_000)
  return placed === "anchor" ? `±${seconds}s` : `approx. ±${seconds}s`
}

const base = (entry: ScoresheetEntry) => (entry.kind === "goal" ? entry.goal : entry.penalty)

export const entryKey = (entry: ScoresheetEntry) => base(entry).key

export const entryTeam = (entry: ScoresheetEntry) => base(entry).team

export const orderedEntries = ({ scoresheet }: PlacedScoresheet): ReadonlyArray<ScoresheetEntry> =>
  [
    ...scoresheet.goals.map((goal): ScoresheetEntry => ({ kind: "goal", goal })),
    ...scoresheet.penalties.map((penalty): ScoresheetEntry => ({ kind: "penalty", penalty })),
  ].toSorted((a, b) => {
    const [first, second] = [base(a), base(b)]
    return (
      first.period - second.period ||
      clockSeconds(second.clock) - clockSeconds(first.clock) ||
      Number(a.kind === "penalty") - Number(b.kind === "penalty")
    )
  })
