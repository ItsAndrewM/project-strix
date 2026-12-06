import type { SeasonGame, SeasonGamesPage } from "@strix/contracts"
import { Link } from "@tanstack/react-router"
import { Badge } from "@/components/ui/badge"
import { ImportDialog } from "./import-dialog.tsx"
import { formatScore, formatStart, surfaceLabel } from "./utils.ts"

interface SeasonGameRowProps {
  readonly game: SeasonGame
  readonly surfaces: SeasonGamesPage["surfaces"]
}

export const SeasonGameRow = ({ game, surfaces }: SeasonGameRowProps) => {
  const score = formatScore(game)
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <time className="text-sm text-muted-foreground tabular-nums">{formatStart(game.scheduledStart)}</time>
      <span className="font-medium">{`${game.away} at ${game.home}`}</span>
      {score === null ? null : <span className="tabular-nums">{score}</span>}
      <Badge variant={game.surfaceId === null ? "outline" : "secondary"}>{surfaceLabel(game, surfaces)}</Badge>
      <div className="ml-auto flex items-center gap-3">
        {game.livebarnUrl === null ? null : (
          <a
            href={game.livebarnUrl}
            target="_blank"
            rel="noreferrer"
            className="text-sm text-primary underline-offset-4 hover:underline"
          >
            Open on LiveBarn
          </a>
        )}
        {game.strixGameId === null ? (
          <ImportDialog gamesheetGameId={game.gamesheetGameId} />
        ) : (
          <Link
            to="/games/$gameId"
            params={{ gameId: game.strixGameId }}
            className="text-sm text-primary underline-offset-4 hover:underline"
          >
            In Strix
          </Link>
        )}
      </div>
    </div>
  )
}
