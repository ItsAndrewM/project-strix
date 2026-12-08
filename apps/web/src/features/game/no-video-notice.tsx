import type { Game } from "@strix/contracts"
import { livebarnLink } from "@strix/domain"
import { GameNotice } from "./game-notice.tsx"
import { ResourceForm } from "./resource-form.tsx"

const livebarnUrlOf = ({ gamesheet }: Game): string | null =>
  gamesheet === null || gamesheet.surfaceId === null || gamesheet.scheduledStart === null
    ? null
    : livebarnLink(gamesheet.surfaceId, gamesheet.scheduledStart)

export const NoVideoNotice = ({ game }: { readonly game: Game }) => {
  const livebarnUrl = livebarnUrlOf(game)
  const form = <ResourceForm gameId={game.id} />
  return livebarnUrl === null ? (
    <GameNotice title="No video yet" action={form}>
      Give this game a video source to begin.
    </GameNotice>
  ) : (
    <GameNotice
      title="No video yet"
      action={
        <>
          <a
            href={livebarnUrl}
            target="_blank"
            rel="noreferrer"
            className="justify-self-start text-sm text-primary underline-offset-4 hover:underline"
          >
            Open on LiveBarn
          </a>
          {form}
        </>
      }
    >
      Download this game's recordings from LiveBarn, join them into one file, then paste its URL below.
    </GameNotice>
  )
}
