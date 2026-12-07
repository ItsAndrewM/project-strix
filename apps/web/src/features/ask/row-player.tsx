import type { AnswerRow } from "@strix/contracts"
import { QueryError } from "@/components/query-error.tsx"
import { describeError } from "@/lib/describe-error.ts"
import { ClipPlayer } from "../game/clip-player.tsx"
import type { useRowPlayer } from "./use-row-player.ts"

type RowPlayerState = ReturnType<typeof useRowPlayer>

const PlayerBody = ({ player }: { readonly player: RowPlayerState & { readonly playing: AnswerRow } }) => {
  const { playing, clip, startAtMs, loading, error, retry } = player
  if (loading) {
    return <p className="rounded-lg bg-muted px-3 py-10 text-center text-sm text-muted-foreground">Loading clip…</p>
  }
  if (error !== null) return <QueryError bare={false} message={describeError(error)} onRetry={retry} />
  if (clip === null) return <p className="text-sm text-muted-foreground">This clip is not available.</p>
  return (
    <ClipPlayer
      key={`${playing.gameId}:${playing.clipIndex}:${playing.videoMs}`}
      gameId={playing.gameId}
      clip={clip}
      startAtMs={startAtMs}
      autoPlay
      ref={null}
    />
  )
}

export const RowPlayer = ({ player }: { readonly player: RowPlayerState }) => {
  const { playing } = player
  if (playing === null) return null
  return (
    <div className="order-first [&_video]:mx-auto [&_video]:max-h-[40vh] lg:sticky lg:top-4 lg:order-last lg:self-start lg:[&_video]:max-h-none">
      <PlayerBody player={{ ...player, playing }} />
    </div>
  )
}
