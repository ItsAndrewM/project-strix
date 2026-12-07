import { describeError } from "@/lib/describe-error.ts"
import { ClipPlayer } from "../game/clip-player.tsx"
import type { useRowPlayer } from "./use-row-player.ts"

export const RowPlayer = ({ player }: { readonly player: ReturnType<typeof useRowPlayer> }) => {
  const { playing, clip, startAtMs, loading, failed } = player
  if (playing === null) return null
  if (loading) {
    return <p className="rounded-lg bg-muted px-3 py-10 text-center text-sm text-muted-foreground">Loading clip…</p>
  }
  if (failed)
    return (
      <p role="alert" className="text-sm text-destructive">
        {describeError(new Error())}
      </p>
    )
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
