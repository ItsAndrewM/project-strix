import { Button } from "@/components/ui/button"

interface QueryErrorProps {
  readonly message: string
  readonly onRetry: () => void
  readonly bare: boolean
}

export const QueryError = ({ message, onRetry, bare }: QueryErrorProps) => (
  <div
    className={
      bare
        ? "grid justify-items-center gap-3 rounded-xl border border-dashed px-4 py-10 text-sm text-muted-foreground"
        : "flex flex-wrap items-center gap-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive"
    }
  >
    <p role="alert">{message}</p>
    <Button variant="outline" size="sm" onClick={onRetry}>
      Retry
    </Button>
  </div>
)
