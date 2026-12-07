import type { Answer, AnswerRow } from "@strix/contracts"
import { AnswerRowItem } from "./answer-row.tsx"
import { countLine, scopeLine } from "./ask-format.ts"

interface AnswerListProps {
  readonly answer: Answer
  readonly busyRow: AnswerRow | null
  readonly onPlay: (row: AnswerRow) => void
}

export const AnswerList = ({ answer, busyRow, onPlay }: AnswerListProps) => (
  <div className="grid content-start gap-3">
    <div className="grid gap-0.5">
      <p className="text-lg font-semibold">{countLine(answer.count, answer.plan.event)}</p>
      <p className="text-sm text-muted-foreground">{scopeLine(answer.gamesInScope)}</p>
    </div>
    {answer.notes.length === 0 ? null : (
      <ul className="grid gap-1 text-sm text-muted-foreground">
        {answer.notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    )}
    {answer.rows.length === 0 ? null : (
      <ul className="divide-y rounded-xl border">
        {answer.rows.map((row, index) => (
          <li key={`${row.gameId}-${index}`}>
            <AnswerRowItem row={row} busy={row === busyRow} onPlay={onPlay} />
          </li>
        ))}
      </ul>
    )}
  </div>
)
