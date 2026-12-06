/**
 * The data track of each recording, read one recording at a time on slicer slot 0 beside the range jobs. A recording
 * is `pending` until its job answers, then `done`, `none` (the video carries no data) or `failed` after one retry; a
 * failed recording never stops the others. A job's lines are held until it ends, so an attempt that fails or times out
 * records nothing. `recordData` replaces what a recording contributed, so recording it twice leaves one set of entries.
 * Entry times are made absolute by adding the lengths of the recordings before it. Only one run goes at a time per
 * instance; after an eviction the alarm starts a new run for the recordings still pending.
 */
import { logDataFailure, logDataRetry } from "../logs.ts"
import type { DataProgress } from "../slicer/protocol.ts"
import type { IngestDeps } from "./ingest.ts"
import { sourcesOf } from "./ranges.ts"
import { changeGame, markRecordingData, readGame, readRecordings } from "./store.ts"

export const DATA_TIMEOUT_MS = 12 * 60_000
export const DATA_CHECK_MS = 60_000

const DATA_ATTEMPTS = 2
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
  const videoGameId = readRecordings(sql).find((recording) => recording.gameIdInVideo !== null)?.gameIdInVideo ?? null
  changeGame(sql, (game) => ({ ...game, videoGameId }))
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

const isPending = (sql: SqlStorage, idx: number): boolean =>
  readRecordings(sql).find((recording) => recording.index === idx)?.data === "pending"

const runRecording = async (deps: IngestDeps, idx: number, attempt: number): Promise<void> => {
  const { sql } = deps.ctx.storage
  try {
    const lines = await readOnce(deps, idx)
    if (isPending(sql, idx)) recordData(sql, idx, lines)
  } catch (cause) {
    if (attempt < DATA_ATTEMPTS) {
      logDataRetry(deps.gameId, idx, cause)
      return runRecording(deps, idx, attempt + 1)
    }
    logDataFailure(deps.gameId, idx, cause)
    if (isPending(sql, idx)) markRecordingData(sql, idx, "failed")
  }
}

export const runData = async (deps: IngestDeps): Promise<void> => {
  const { storage } = deps.ctx
  if (running.has(storage)) return
  running.add(storage)
  try {
    for (const { index } of readRecordings(storage.sql)) {
      if (!isPending(storage.sql, index)) continue
      await runRecording(deps, index, 1)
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
