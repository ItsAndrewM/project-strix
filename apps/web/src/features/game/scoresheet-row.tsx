import type { Placement, SheetTeam } from "@strix/contracts"
import { cn } from "cn"
import { placementLabel, periodLabel, playerLabel, type ScoresheetEntry } from "./scoresheet-format.ts"

interface ScoresheetRowProps {
  readonly entry: ScoresheetEntry
  readonly team: SheetTeam
  readonly placement: Placement
  readonly onSelectClip: (index: number) => void
}

const Tag = ({ children }: { readonly children: string }) => (
  <span className="rounded bg-muted px-1 text-[0.65rem] font-medium">{children}</span>
)

const Detail = ({ entry, team }: Pick<ScoresheetRowProps, "entry" | "team">) => {
  if (entry.kind === "penalty") {
    const { playerId, label, minutes } = entry.penalty
    return (
      <span className="text-xs text-muted-foreground">
        {playerLabel(team, playerId)} · {label ?? "Penalty"}
        {minutes === null ? null : ` · ${minutes} min`}
      </span>
    )
  }
  const { scorerId, assistIds, powerPlay, shortHanded, emptyNet } = entry.goal
  return (
    <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <span>{playerLabel(team, scorerId)}</span>
      {assistIds.length > 0 && <span>({assistIds.map((id) => playerLabel(team, id)).join(", ")})</span>}
      {powerPlay && <Tag>PP</Tag>}
      {shortHanded && <Tag>SH</Tag>}
      {emptyNet && <Tag>EN</Tag>}
    </span>
  )
}

const rowClass = "flex w-full items-start gap-3 px-4 py-2.5 text-left"

export const ScoresheetRow = ({ entry, team, placement, onSelectClip }: ScoresheetRowProps) => {
  const { period, clock } = entry.kind === "goal" ? entry.goal : entry.penalty
  const content = (
    <>
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="truncate text-[0.7rem] text-muted-foreground tabular-nums">
          {periodLabel(period)} {clock} · {entry.kind === "goal" ? "Goal" : "Penalty"} · {team.title}
        </span>
        <Detail entry={entry} team={team} />
      </span>
      <span className="flex-none text-xs text-muted-foreground tabular-nums">{placementLabel(placement)}</span>
    </>
  )
  if (placement.placed === "none" || placement.clipIndex === null) return <div className={rowClass}>{content}</div>
  const clipIndex = placement.clipIndex
  return (
    <button
      type="button"
      onClick={() => onSelectClip(clipIndex)}
      className={cn(rowClass, "transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted/60")}
    >
      {content}
    </button>
  )
}
