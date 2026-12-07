import type { AskedQuestion } from "@strix/contracts"
import { useRecentQuestions } from "@/api/questions.ts"

export const RecentQuestions = ({ onPick }: { readonly onPick: (question: AskedQuestion) => void }) => {
  const recent = useRecentQuestions()
  if (recent.isError) return <p className="text-sm text-muted-foreground">Recent questions could not be loaded.</p>
  if (recent.data === undefined || recent.data.length === 0) return null
  return (
    <section aria-labelledby="recent-heading" className="grid gap-2">
      <h2 id="recent-heading" className="text-sm font-medium text-muted-foreground">
        Recent questions
      </h2>
      <ul className="flex flex-wrap gap-2">
        {recent.data.map((question) => (
          <li key={question.id}>
            <button
              type="button"
              onClick={() => onPick(question)}
              className="rounded-full border px-3 py-1 text-sm transition-colors hover:bg-muted/60 focus-visible:bg-muted/60"
            >
              {question.text}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
