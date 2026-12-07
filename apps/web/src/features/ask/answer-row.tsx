import type { AnswerRow } from "@strix/contracts"
import { cn } from "cn"
import { placementLabel } from "../game/scoresheet-format.ts"
import { isPlayable, rowHeading, rowPlacement } from "./ask-format.ts"

interface AnswerRowItemProps {
  readonly row: AnswerRow
  readonly busy: boolean
  readonly onPlay: (row: AnswerRow) => void
}

const rowClass = "flex w-full items-start gap-3 px-4 py-2.5 text-left"

export const AnswerRowItem = ({ row, busy, onPlay }: AnswerRowItemProps) => {
  const content = (
    <>
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="truncate text-[0.7rem] text-muted-foreground tabular-nums">{rowHeading(row)}</span>
        <span className="text-sm">{row.text}</span>
      </span>
      <span className="flex-none text-xs text-muted-foreground tabular-nums">
        {busy ? "Loading clip…" : placementLabel(rowPlacement(row))}
      </span>
    </>
  )
  if (!isPlayable(row)) return <div className={rowClass}>{content}</div>
  return (
    <button
      type="button"
      aria-busy={busy}
      onClick={() => onPlay(row)}
      className={cn(rowClass, "transition-colors outline-none hover:bg-muted/60 focus-visible:bg-muted/60")}
    >
      {content}
    </button>
  )
}
