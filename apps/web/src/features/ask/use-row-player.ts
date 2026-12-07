import type { AnswerRow } from "@strix/contracts"
import { useState } from "react"
import { useClips } from "@/api/clips.ts"
import { startWithinClip } from "./ask-format.ts"

export const useRowPlayer = () => {
  const [playing, setPlaying] = useState<AnswerRow | null>(null)
  const clips = useClips(playing?.gameId ?? "", playing !== null)
  const clip = clips.data?.find(({ index }) => index === playing?.clipIndex) ?? null
  const startAtMs = playing?.videoMs == null || clip === null ? 0 : startWithinClip(playing.videoMs, clip.startMs)
  return {
    playing,
    clip,
    startAtMs,
    loading: playing !== null && clips.isPending,
    error: playing === null ? null : clips.error,
    retry: () => void clips.refetch(),
    play: setPlaying,
    stop: () => setPlaying(null),
  }
}
