import { cn } from "cn"
import { QueryError } from "@/components/query-error.tsx"
import { describeError } from "@/lib/describe-error.ts"
import { AnswerList } from "./answer-list.tsx"
import { AskForm } from "./ask-form.tsx"
import { chipsFor } from "./chips.ts"
import { PlanChips } from "./plan-chips.tsx"
import { RecentQuestions } from "./recent-questions.tsx"
import { RowPlayer } from "./row-player.tsx"
import { useAskPage } from "./use-ask-page.ts"

export const AskPage = () => {
  const { text, setText, shown, failure, pending, submit, edit, askAgain, player } = useAskPage()
  return (
    <section aria-labelledby="ask-heading" className="grid gap-4">
      <h1 id="ask-heading" className="text-2xl font-semibold tracking-tight">
        Ask
      </h1>
      <AskForm text={text} pending={pending} onText={setText} onSubmit={submit} />
      {failure === null ? null : (
        <QueryError bare={false} message={describeError(failure.error)} onRetry={failure.retry} />
      )}
      {shown === null ? null : (
        <>
          <PlanChips
            chips={chipsFor(shown.answer.plan, shown.answer.options)}
            unsure={shown.unsure}
            disabled={pending}
            onChange={edit}
          />
          <div className={cn("grid gap-4", player.playing !== null && "lg:grid-cols-2")}>
            <RowPlayer player={player} />
            <AnswerList answer={shown.answer} busyRow={player.loading ? player.playing : null} onPlay={player.play} />
          </div>
        </>
      )}
      <RecentQuestions disabled={pending} onPick={askAgain} />
    </section>
  )
}
