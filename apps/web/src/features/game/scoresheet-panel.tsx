import { useRefreshScoresheet, useScoresheet } from "@/api/games.ts"
import { Button } from "@/components/ui/button"
import { describeError } from "@/lib/describe-error.ts"
import { entryKey, entryTeam, orderedEntries } from "./scoresheet-format.ts"
import { ScoresheetRow } from "./scoresheet-row.tsx"

interface ScoresheetPanelProps {
  readonly gameId: string
  readonly onSelectClip: (index: number) => void
}

const NONE = { placed: "none", videoMs: null, precisionMs: null, clipIndex: null } as const

const Notice = ({ children }: { readonly children: string }) => (
  <p className="px-4 py-8 text-center text-sm text-muted-foreground">{children}</p>
)

export const ScoresheetPanel = ({ gameId, onSelectClip }: ScoresheetPanelProps) => {
  const scoresheet = useScoresheet(gameId)
  const refresh = useRefreshScoresheet(gameId)
  const entries = scoresheet.data === undefined ? [] : orderedEntries(scoresheet.data)
  return (
    <section
      aria-labelledby="scoresheet-heading"
      className="flex min-h-0 flex-col border-b lg:w-[42%] lg:border-r lg:border-b-0"
    >
      <header className="flex items-center gap-3 border-b px-4 py-2.5">
        <h2 id="scoresheet-heading" className="text-sm font-semibold">
          Scoresheet
          <span className="ml-1.5 font-normal text-muted-foreground tabular-nums">{entries.length}</span>
        </h2>
        <Button
          className="ml-auto"
          size="sm"
          variant="outline"
          disabled={refresh.isPending}
          onClick={() => refresh.mutate()}
        >
          Refresh scoresheet
        </Button>
      </header>
      {refresh.error !== null && (
        <p role="alert" className="border-b px-4 py-2 text-sm text-destructive">
          {describeError(refresh.error)}
        </p>
      )}
      {scoresheet.isPending && <Notice>Loading scoresheet…</Notice>}
      {scoresheet.isError && (
        <div role="alert" className="grid justify-items-center gap-2 px-4 py-8 text-sm text-destructive">
          {describeError(scoresheet.error)}
          <Button size="sm" variant="outline" onClick={() => void scoresheet.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {scoresheet.data !== undefined && (
        <ul className="max-h-[32rem] divide-y overflow-y-auto lg:max-h-[42rem]">
          {entries.map((entry) => (
            <li key={entryKey(entry)}>
              <ScoresheetRow
                entry={entry}
                team={scoresheet.data.scoresheet[entryTeam(entry)]}
                placement={scoresheet.data.placements[entryKey(entry)] ?? NONE}
                onSelectClip={onSelectClip}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
