/**
 * The range runner. Each range of a started game becomes one slice job; up to six run at once. A job's clip lines are
 * recorded as they stream, so a job that dies mid-range fails only its range and keeps the clips it already recorded;
 * the windows it did not reach, like any window the slicer reports failed, are recorded as unsliced clips.
 * Requests (presigned URLs included) are built when a range begins, not when the game starts, so a range that waits
 * for a slot never carries expired URLs. Range records live in synchronous DO KV so concurrent ranges never lose an
 * update between a read and a write. Once the alarm has failed a range as timed out, whatever its job still reports
 * is ignored: the game has settled on that failure and a late clip must not contradict it.
 * The jobs running in this instance are tracked in `deps.active`, range index to concurrency slot; a reset or eviction
 * empties it while the records still say running, so the alarm resumes those ranges (and the queued ones whenever a
 * slot is free), slicing only the windows that have no clip yet. A job that dies, as every job does when a rollout or
 * reset recycles its container, hands its range back to the queue for the alarm to resume; a range that goes quiet
 * for `RANGE_TIMEOUT_MS` is retried the same way. Only `MAX_RANGE_STRIKES` jobs in a row that end without recording a
 * window fail the range (see progress.ts). Claiming a range numbers the job with the range's attempt count, and a job acts on its range only while
 * its number is current, so a job the alarm gave up on cannot clobber its successor; its `active` entry likewise stays
 * until that job returns or a successor replaces it, so a stalled job keeps its slot counted against the game's
 * concurrency and never frees a successor's entry. The alarm decides what to resume
 * from a read it takes with no await before the requeue, so it never resurrects a range the slot loop has just
 * claimed. A range's job is sent to the slicer of its slot, so a
 * game never asks for more containers than it runs ranges at once. Every window a job reports touches the range's
 * `progressAt`, which is what the timeout watches.
 */
import type { Clip, Rendition, Source } from "@strix/contracts"
import { type Range, rangesFor, type Window } from "@strix/domain"
import { logRangeFailure, logRangeResumed, logRangeRetry, logWindowFailure } from "../logs.ts"
import type { SliceProgress, SliceRequest, SliceWindow } from "../slicer/protocol.ts"
import type { ActiveJob, IngestDeps } from "./ingest.ts"
import {
  failedRangeIndexes,
  failureAfterRanges,
  MAX_RANGE_STRIKES,
  orphanedRangeIndexes,
  RANGE_LOST,
  RANGE_TIMED_OUT,
  rangeFailureReason,
  type RangeRecord,
  type RangeStatus,
  type Ranges,
  stalledRangeIndexes,
  statusAfterRanges,
  timeOutRanges,
} from "./progress.ts"
import { changeGame, readGame, readiedIfClassified, saveUnslicedWindow, sliceCountsOf, slicedIndexes } from "./store.ts"

type Job = readonly [index: number, range: Range]

export const SLICING_CHECK_MS = 60_000

const RANGES_KEY = "ranges"
const CONCURRENT_RANGES = 6
const CLIP_RENDITIONS: ReadonlyArray<Rendition> = ["model-480", "model-720", "view"]

export const readRanges = (storage: DurableObjectStorage): Ranges => storage.kv.get<Ranges>(RANGES_KEY) ?? {}

const writeRanges = (storage: DurableObjectStorage, ranges: Ranges): void => {
  storage.kv.put(RANGES_KEY, ranges)
}

export const queueRanges = (storage: DurableObjectStorage, count: number, now: number): void => {
  writeRanges(
    storage,
    Object.fromEntries(Array.from({ length: count }, (_, index) => [index, { status: "queued", startedAt: now }])),
  )
}

const withStrikes = (record: RangeRecord, strikes: number): RangeRecord =>
  strikes > 0 ? { ...record, strikes } : record

const baseRecord = (status: RangeStatus, startedAt: number, attempts: number | undefined): RangeRecord =>
  attempts === undefined ? { status, startedAt } : { status, startedAt, attempts }

const markDone = (storage: DurableObjectStorage, index: number): void => {
  const ranges = readRanges(storage)
  const previous = ranges[index]
  writeRanges(storage, {
    ...ranges,
    [index]: baseRecord("done", previous?.startedAt ?? Date.now(), previous?.attempts),
  })
}

const claimRange = (storage: DurableObjectStorage, index: number): number => {
  const ranges = readRanges(storage)
  const previous = ranges[index]
  const attempts = (previous?.attempts ?? 0) + 1
  const record = withStrikes({ status: "running", startedAt: Date.now(), attempts }, previous?.strikes ?? 0)
  writeRanges(storage, { ...ranges, [index]: record })
  return attempts
}

const strikesAfter = (record: RangeRecord | undefined): number => {
  const strikes = record?.strikes ?? 0
  if (record?.status !== "running") return strikes
  return record.progressAt === undefined ? strikes + 1 : 0
}

const failRange = (storage: DurableObjectStorage, index: number, reason: string, strikes: number): void => {
  const ranges = readRanges(storage)
  const previous = ranges[index]
  const record = withStrikes(baseRecord("failed", previous?.startedAt ?? Date.now(), previous?.attempts), strikes)
  writeRanges(storage, { ...ranges, [index]: { ...record, reason } })
}

const requeueRange = (storage: DurableObjectStorage, index: number, strikes: number): void => {
  const ranges = readRanges(storage)
  const record = withStrikes(baseRecord("queued", Date.now(), ranges[index]?.attempts), strikes)
  writeRanges(storage, { ...ranges, [index]: record })
}

const owns = (storage: DurableObjectStorage, index: number, attempt: number): boolean => {
  const record = readRanges(storage)[index]
  return record?.status === "running" && record.attempts === attempt
}

const putsFor = async (deps: IngestDeps, index: number): Promise<SliceWindow["puts"]> => {
  const put = (rendition: Rendition) => deps.urls.put(`clips/${deps.gameId}/${index}/${rendition}.mp4`)
  const [model480, model720, view] = await Promise.all([put("model-480"), put("model-720"), put("view")])
  return { "model-480": model480, "model-720": model720, view }
}

export const sourcesOf = async (deps: IngestDeps, source: Source): Promise<string[]> => {
  if (source.kind === "upload") return [await deps.urls.get(source.key)]
  return source.kind === "url" ? [source.url] : [...source.urls]
}

const sliceRequestFor = async (deps: IngestDeps, range: Range): Promise<SliceRequest> => {
  const game = readGame(deps.ctx.storage.sql)
  if (game?.source == null) throw new Error("a started game has no source")
  const sources = await sourcesOf(deps, game.source)
  const windows = await Promise.all(
    range.windows.map(async ({ index, startMs, durationMs }) => ({
      index,
      startMs,
      durationMs,
      puts: await putsFor(deps, index),
    })),
  )
  return { sources, crop: game.crop, windows }
}

const windowOf = (range: Range, index: number): Window => {
  const window = range.windows.find((candidate) => candidate.index === index)
  if (window === undefined) throw new Error(`the slicer reported window ${index}, which its range does not hold`)
  return window
}

const clipOf = (window: Window): Clip => ({
  index: window.index,
  startMs: window.startMs,
  durationMs: window.durationMs,
  renditions: CLIP_RENDITIONS,
  state: null,
  stateConfidence: null,
  classification: "pending",
})

const recordUnsliced = async (deps: IngestDeps, windows: ReadonlyArray<Window>): Promise<void> => {
  const { sql } = deps.ctx.storage
  const written = windows.map((window) => saveUnslicedWindow(sql, window))
  if (!written.includes(true)) return
  changeGame(sql, (game) => game)
  await deps.publish(["clips", "game"])
}

const touchRange = (storage: DurableObjectStorage, index: number): void => {
  const ranges = readRanges(storage)
  const record = ranges[index]
  if (record !== undefined) writeRanges(storage, { ...ranges, [index]: { ...record, progressAt: Date.now() } })
}

const progressFor =
  (deps: IngestDeps, index: number, attempt: number, range: Range) =>
  async (progress: SliceProgress): Promise<void> => {
    if (!owns(deps.ctx.storage, index, attempt)) return
    if (progress.kind === "clip") {
      await deps.clipReady(clipOf(windowOf(range, progress.index)))
    } else if (progress.kind === "failed") {
      logWindowFailure(deps.gameId, progress.index, progress.reason)
      await recordUnsliced(deps, [windowOf(range, progress.index)])
    }
    if (progress.kind !== "done" && owns(deps.ctx.storage, index, attempt)) touchRange(deps.ctx.storage, index)
  }

interface Claim {
  readonly index: number
  readonly attempt: number
  readonly slot: number
}

const sliceRange = async (deps: IngestDeps, { index, attempt, slot }: Claim, range: Range): Promise<void> => {
  const { storage } = deps.ctx
  try {
    if (range.windows.length > 0) {
      const slicer = await deps.slicer(slot)
      await slicer.slice(await sliceRequestFor(deps, range), progressFor(deps, index, attempt, range))
    }
    if (owns(storage, index, attempt)) markDone(storage, index)
  } catch (cause) {
    if (!owns(storage, index, attempt)) return
    const strikes = strikesAfter(readRanges(storage)[index])
    if (strikes < MAX_RANGE_STRIKES) {
      logRangeRetry(deps.gameId, index, strikes, cause)
      requeueRange(storage, index, strikes)
      return
    }
    logRangeFailure(deps.gameId, index, cause)
    failRange(storage, index, rangeFailureReason(cause), strikes)
    await recordUnsliced(deps, range.windows)
  }
}

const freeSlot = (active: ReadonlyMap<number, ActiveJob>): number => {
  const taken = new Set([...active.values()].map((job) => job.slot))
  return (
    Array.from({ length: CONCURRENT_RANGES }, (_, slot) => slot).find((slot) => !taken.has(slot)) ?? CONCURRENT_RANGES
  )
}

const runRange = async (deps: IngestDeps, index: number, range: Range): Promise<void> => {
  const { storage } = deps.ctx
  if (readRanges(storage)[index]?.status !== "queued") return
  const attempt = claimRange(storage, index)
  const slot = freeSlot(deps.active)
  deps.active.set(index, { slot, attempt })
  try {
    await sliceRange(deps, { index, attempt, slot }, range)
  } finally {
    if (deps.active.get(index)?.attempt === attempt) deps.active.delete(index)
  }
}

const settle = async (deps: IngestDeps): Promise<void> => {
  const { storage } = deps.ctx
  if (readGame(storage.sql)?.status !== "slicing") return
  const ranges = readRanges(storage)
  const counts = sliceCountsOf(storage.sql)
  const status = readiedIfClassified(storage.sql, statusAfterRanges(ranges, counts.sliced))
  if (status === "slicing") return
  changeGame(storage.sql, (game) => ({ ...game, status, failure: failureAfterRanges(ranges, counts) }))
  await deps.publish(["game"])
}

const runJobs = async (deps: IngestDeps, jobs: ReadonlyArray<Job>): Promise<void> => {
  const pending = [...jobs]
  const slot = async (): Promise<void> => {
    const next = pending.shift()
    if (next === undefined) return
    await runRange(deps, ...next)
    await slot()
  }
  const slots = Math.min(CONCURRENT_RANGES - deps.active.size, pending.length)
  await Promise.all(Array.from({ length: Math.max(0, slots) }, slot))
  await settle(deps)
}

export const runRanges = (deps: IngestDeps, ranges: ReadonlyArray<Range>): Promise<void> =>
  runJobs(deps, [...ranges.entries()])

const windowsOfFailedRanges = (ranges: Ranges, durationMs: number): ReadonlyArray<Window> => {
  const all = rangesFor(durationMs)
  return failedRangeIndexes(ranges).flatMap((index) => all[index]?.windows ?? [])
}

const resumeJob = (deps: IngestDeps, index: number, range: Range, sliced: ReadonlySet<number>): Job | null => {
  const { storage } = deps.ctx
  const strikes = strikesAfter(readRanges(storage)[index])
  if (strikes >= MAX_RANGE_STRIKES) {
    logRangeFailure(deps.gameId, index, RANGE_LOST)
    failRange(storage, index, RANGE_LOST, strikes)
    return null
  }
  requeueRange(storage, index, strikes)
  const windows = range.windows.filter((window) => !sliced.has(window.index))
  logRangeResumed(deps.gameId, index, windows.length)
  return [index, { ...range, windows }]
}

const resume = (deps: IngestDeps, durationMs: number): ReadonlyArray<Window> => {
  const { storage } = deps.ctx
  const indexes = orphanedRangeIndexes(readRanges(storage), new Set(deps.active.keys()), CONCURRENT_RANGES)
  const all = rangesFor(durationMs)
  const sliced = slicedIndexes(storage.sql)
  const lost: Window[] = []
  const jobs = indexes.flatMap((index) => {
    const range = all[index]
    const job = range === undefined ? null : resumeJob(deps, index, range, sliced)
    if (job === null) lost.push(...(range?.windows ?? []))
    return job === null ? [] : [job]
  })
  if (jobs.length > 0) deps.ctx.waitUntil(runJobs(deps, jobs))
  return lost
}

const retryStalled = (deps: IngestDeps, now: number): void => {
  const { storage } = deps.ctx
  for (const index of stalledRangeIndexes(readRanges(storage), now)) {
    const strikes = (readRanges(storage)[index]?.strikes ?? 0) + 1
    if (strikes >= MAX_RANGE_STRIKES) continue
    logRangeRetry(deps.gameId, index, strikes, RANGE_TIMED_OUT)
    requeueRange(storage, index, strikes)
  }
}

export const checkRanges = async (deps: IngestDeps): Promise<void> => {
  const { storage } = deps.ctx
  const game = readGame(storage.sql)
  if (game?.status !== "slicing") return
  retryStalled(deps, Date.now())
  const ranges = timeOutRanges(readRanges(storage), Date.now())
  writeRanges(storage, ranges)
  await recordUnsliced(deps, windowsOfFailedRanges(ranges, game.durationMs ?? 0))
  await recordUnsliced(deps, resume(deps, game.durationMs ?? 0))
  await settle(deps)
  if (readGame(storage.sql)?.status === "slicing") await storage.setAlarm(Date.now() + SLICING_CHECK_MS)
}
