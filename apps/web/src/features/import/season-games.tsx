import { useSeasonGames } from "@/api/seasons.ts"
import { Button } from "@/components/ui/button"
import { describeError } from "@/lib/describe-error.ts"
import { QueryError } from "./query-error.tsx"
import { SeasonGameRow } from "./season-game-row.tsx"

const Message = ({ children }: { readonly children: string }) => (
  <p className="rounded-xl border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">{children}</p>
)

export const SeasonGames = ({ seasonId }: { readonly seasonId: number }) => {
  const query = useSeasonGames(seasonId)
  if (query.isPending) return <Message>Loading games…</Message>
  if (query.data === undefined) {
    return <QueryError bare message={describeError(query.error ?? new Error())} onRetry={() => void query.refetch()} />
  }
  const pages = query.data.pages
  const games = pages.flatMap((page) => page.games)
  const surfaces = pages.at(-1)?.surfaces ?? "unavailable"
  if (games.length === 0) return <Message>No games in this season.</Message>
  return (
    <div className="grid gap-3">
      <ul className="grid gap-2">
        {games.map((game) => (
          <li key={game.gamesheetGameId} className="rounded-xl border px-4 py-3">
            <SeasonGameRow game={game} surfaces={surfaces} />
          </li>
        ))}
      </ul>
      {query.isError ? (
        <QueryError
          bare={false}
          message={describeError(query.error)}
          onRetry={() => void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())}
        />
      ) : null}
      {query.hasNextPage ? (
        <Button
          variant="outline"
          className="justify-self-start"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          Load more
        </Button>
      ) : null}
    </div>
  )
}
