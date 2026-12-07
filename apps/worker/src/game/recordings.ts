/**
 * The data track of each recording, read one recording at a time on slicer slot 0 beside the range jobs. A recording
 * is `pending` until its job answers, then `done` or `none` (the video carries no data). A read that fails leaves the
 * recording `pending` and counts the attempt, so the alarm's minute check retries it; the fifth failure marks it
 * `failed`. A failed recording never stops the others. A job's lines are held until it ends, so an attempt that fails
 * or times out records nothing. `recordData` replaces what a recording contributed, so recording it twice leaves one
 * set of entries. Entry times are made absolute by adding the lengths of the recordings before it. Setting a source
 * gives it a new generation, and a run writes only while the generation it started under is current, so a run that
 * outlives its source never touches the new source's recordings. Only one run goes at a time per instance; after an
 * eviction the alarm starts a new run for the recordings still pending.
 */
import { logDataFailure, logDataRetry } from "../logs.ts"
import type { DataProgress } from "../slicer/protocol.ts"
import type { IngestDeps } from "./ingest.ts"
import { sourcesOf } from "./ranges.ts"
import {
  changeGame,
  countDataAttempt,
  markRecordingData,
  readGame,
  readRecordings,
  type RecordingRow,
} from "./store.ts"

export const DATA_TIMEOUT_MS = 12 * 60_000
export const DATA_CHECK_MS = 60_000

const DATA_ATTEMPTS = 5
const GENERATION_KEY = "source-generation"
const STARTED = new Set(["slicing", "classifying", "ready"])
const running = new WeakSet<DurableObjectStorage>()

const saveEntries = (
  sql: SqlStorage,
  idx: number,
  offsetMs: number,
  entries: ReadonlyArray<Extract<DataProgress, { kind: "entry" }>>,
): void => {
  sql.exec("DELETE FROM entries WHERE recording_idx = ?", idx)
  for (const entry of entries) {
    sql.exec(
      "INSERT INTO entries (recording_idx, video_ms, type, side, period, clock, player_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
      idx,
      entry.ptsMs + offsetMs,
      entry.type,
      entry.side,
      entry.period,
      entry.clock,
      entry.playerId,
    )
  }
}

const videoGameIdOf = (recordings: ReadonlyArray<RecordingRow>, importedGameId: number | null): number | null => {
  const ids = recordings.flatMap(({ gameIdInVideo }) => (gameIdInVideo === null ? [] : [gameIdInVideo]))
  return ids.find((id) => id === importedGameId) ?? ids[0] ?? null
}

export const recordData = (sql: SqlStorage, idx: number, progress: ReadonlyArray<DataProgress>): void => {
  const offsetMs = readRecordings(sql)
    .filter((recording) => recording.index < idx)
    .reduce((sum, recording) => sum + recording.durationMs, 0)
  const summary = progress.find((line) => line.kind === "recording")
  const entries = progress.filter((line) => line.kind === "entry")
  saveEntries(sql, idx, offsetMs, entries)
  const wallAtZeroMs = summary?.wallAtZeroMs ?? null
  const gameIdInVideo = summary?.gameIdInVideo ?? null
  const hasData = entries.length > 0 || wallAtZeroMs !== null || gameIdInVideo !== null
  sql.exec(
    "UPDATE recordings SET wall_at_zero_ms = ?, game_id_in_video = ?, data = ? WHERE idx = ?",
    wallAtZeroMs,
    gameIdInVideo,
    hasData ? "done" : "none",
    idx,
  )
  const recordings = readRecordings(sql)
  changeGame(sql, (game) => ({ ...game, videoGameId: videoGameIdOf(recordings, game.gamesheet?.gameId ?? null) }))
}

const withinTimeout = <T>(work: Promise<T>): Promise<T> => {
  let handle: ReturnType<typeof setTimeout> | undefined
  const timedOut = new Promise<never>((_, reject) => {
    handle = setTimeout(() => reject(new Error("data job timed out")), DATA_TIMEOUT_MS)
  })
  return Promise.race([work, timedOut]).finally(() => clearTimeout(handle))
}

const readOnce = async (deps: IngestDeps, idx: number): Promise<ReadonlyArray<DataProgress>> => {
  const game = readGame(deps.ctx.storage.sql)
  if (game?.source == null) throw new Error("a started game has no source")
  const source = (await sourcesOf(deps, game.source))[idx]
  if (source === undefined) throw new Error(`the game's source has no recording ${idx}`)
  const lines: DataProgress[] = []
  const slicer = await deps.slicer(0)
  await withinTimeout(slicer.data({ source }, async (line) => void lines.push(line)))
  return lines
}

export const renewSourceGeneration = (storage: DurableObjectStorage): void => {
  storage.kv.put(GENERATION_KEY, crypto.randomUUID())
}

const generationOf = (storage: DurableObjectStorage): string | null => storage.kv.get<string>(GENERATION_KEY) ?? null

const isPending = (sql: SqlStorage, idx: number): boolean =>
  readRecordings(sql).find((recording) => recording.index === idx)?.data === "pending"

const owns = (storage: DurableObjectStorage, idx: number, generation: string | null): boolean =>
  generationOf(storage) === generation && isPending(storage.sql, idx)

const runRecording = async (deps: IngestDeps, idx: number): Promise<void> => {
  const { storage } = deps.ctx
  const generation = generationOf(storage)
  try {
    const lines = await readOnce(deps, idx)
    if (owns(storage, idx, generation)) recordData(storage.sql, idx, lines)
  } catch (cause) {
    if (!owns(storage, idx, generation)) return
    if (countDataAttempt(storage.sql, idx) < DATA_ATTEMPTS) {
      logDataRetry(deps.gameId, idx, cause)
      return
    }
    logDataFailure(deps.gameId, idx, cause)
    markRecordingData(storage.sql, idx, "failed")
  }
}

export const runData = async (deps: IngestDeps): Promise<void> => {
  const { storage } = deps.ctx
  if (running.has(storage)) return
  running.add(storage)
  try {
    for (const { index } of readRecordings(storage.sql)) {
      if (!isPending(storage.sql, index)) continue
      await runRecording(deps, index)
      await deps.publish(["events", "game"])
    }
  } finally {
    running.delete(storage)
  }
}

export const checkData = async (deps: IngestDeps): Promise<void> => {
  const { storage } = deps.ctx
  const started = STARTED.has(readGame(storage.sql)?.status ?? "created")
  if (!started || !readRecordings(storage.sql).some((recording) => recording.data === "pending")) return
  if (!running.has(storage)) deps.ctx.waitUntil(runData(deps))
  await storage.setAlarm(Date.now() + DATA_CHECK_MS)
}
