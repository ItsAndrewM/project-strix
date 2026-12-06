/**
 * The worker's copy of the slicer container's wire protocol (apps/slicer/src/protocol.ts). The worker may not import
 * the slicer, so the types are re-declared here and test/protocol.test.ts decodes the slicer's committed fixture to
 * catch drift. JSON bodies are narrowed without `typeof`: `Number.isInteger`, `Array.isArray`,
 * `Object(value) === value` and `String(value) === value` each hold only for the JSON kind they name.
 */

export type Rendition = "model-480" | "model-720" | "view"

export interface Crop {
  x: number
  y: number
  width: number
  height: number
}

export interface ProbeRequest {
  sources: string[]
  frameAtMs: number
}

export interface ProbeResult {
  durationMs: number
  recordings: Array<{ durationMs: number }>
  width: number
  height: number
  frameJpegBase64: string
}

export interface SliceWindow {
  index: number
  startMs: number
  durationMs: number
  puts: { "model-480": string; "model-720": string; view: string }
}

export interface SliceRequest {
  sources: string[]
  crop: Crop | null
  windows: Array<SliceWindow>
}

export type SliceProgress =
  | { kind: "clip"; index: number; bytes: { "model-480": number; "model-720": number; view: number } }
  | { kind: "failed"; index: number; reason: string }
  | { kind: "done" }

export interface DataRequest {
  source: string
}

export type DataProgress =
  | { kind: "recording"; wallAtZeroMs: number | null; gameIdInVideo: number | null }
  | {
      kind: "entry"
      ptsMs: number
      type: "goal" | "penalty"
      side: "home" | "away"
      period: number
      clock: string
      playerId: number | null
    }
  | { kind: "done" }

export type JsonValue = string | number | boolean | null | readonly JsonValue[] | JsonObject

export type JsonObject = { readonly [key: string]: JsonValue }

export const RENDITIONS: readonly Rendition[] = ["model-480", "model-720", "view"]

export function isJsonObject(value: JsonValue | undefined): value is JsonObject {
  return value !== undefined && value !== null && !Array.isArray(value) && Object(value) === value
}

export function textOf(value: JsonValue | undefined): string | null {
  return value !== undefined && value !== null && String(value) === value ? value : null
}

export function countOf(value: JsonValue | undefined): number | null {
  return Number.isInteger(value) && Number(value) >= 0 ? Number(value) : null
}

export function hasControlCharacter(text: string): boolean {
  return [...text].some((char) => {
    const code = char.codePointAt(0) ?? 0
    return code < 0x20 || code === 0x7f
  })
}

function isWebSource(source: string | null): source is string {
  if (source === null || hasControlCharacter(source)) return false
  const protocol = URL.parse(source)?.protocol
  return protocol === "http:" || protocol === "https:"
}

function decodeSource(value: JsonValue | undefined): string | null {
  const source = textOf(value)
  return isWebSource(source) ? source : null
}

function decodeSources(value: JsonValue | undefined): string[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  const sources = value.map(textOf)
  return sources.every(isWebSource) ? sources : null
}

function decodeCrop(value: JsonValue | undefined): Crop | null {
  if (!isJsonObject(value)) return null
  const [x, y, width, height] = [countOf(value.x), countOf(value.y), countOf(value.width), countOf(value.height)]
  if (x === null || y === null || !width || !height) return null
  return { x, y, width, height }
}

function decodePuts(value: JsonValue | undefined): SliceWindow["puts"] | null {
  if (!isJsonObject(value)) return null
  const [model480, model720, view] = RENDITIONS.map((rendition) => textOf(value[rendition]))
  if (model480 == null || model720 == null || view == null) return null
  return { "model-480": model480, "model-720": model720, view }
}

function decodeWindow(value: JsonValue): SliceWindow | null {
  if (!isJsonObject(value)) return null
  const [index, startMs, durationMs] = [countOf(value.index), countOf(value.startMs), countOf(value.durationMs)]
  const puts = decodePuts(value.puts)
  if (index === null || startMs === null || !durationMs || puts === null) return null
  return { index, startMs, durationMs, puts }
}

function decodeWindows(value: JsonValue | undefined): Array<SliceWindow> | null {
  if (!Array.isArray(value)) return null
  const windows = value.map(decodeWindow)
  return windows.every((window) => window !== null) ? windows : null
}

export function decodeDataRequest(value: JsonValue): DataRequest | null {
  if (!isJsonObject(value)) return null
  const source = decodeSource(value.source)
  return source === null ? null : { source }
}

export function decodeSliceRequest(value: JsonValue): SliceRequest | null {
  if (!isJsonObject(value)) return null
  const sources = decodeSources(value.sources)
  const crop = value.crop === null ? null : decodeCrop(value.crop)
  const windows = decodeWindows(value.windows)
  if (sources === null || (crop === null && value.crop !== null) || windows === null) return null
  return { sources, crop, windows }
}

function decodeRecordings(value: JsonValue | undefined): ProbeResult["recordings"] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  const durations = value.map((recording) => (isJsonObject(recording) ? countOf(recording.durationMs) : null))
  return durations.every((durationMs) => durationMs !== null) ? durations.map((durationMs) => ({ durationMs })) : null
}

export function decodeProbeResult(value: JsonValue): ProbeResult | null {
  if (!isJsonObject(value)) return null
  const [durationMs, width, height] = [countOf(value.durationMs), countOf(value.width), countOf(value.height)]
  const recordings = decodeRecordings(value.recordings)
  const frameJpegBase64 = textOf(value.frameJpegBase64)
  if (!durationMs || !width || !height || recordings === null || frameJpegBase64 === null) return null
  return { durationMs, recordings, width, height, frameJpegBase64 }
}

function decodeSizes(value: JsonValue | undefined): Extract<SliceProgress, { kind: "clip" }>["bytes"] | null {
  if (!isJsonObject(value)) return null
  const [model480, model720, view] = RENDITIONS.map((rendition) => countOf(value[rendition]))
  if (model480 == null || model720 == null || view == null) return null
  return { "model-480": model480, "model-720": model720, view }
}

function decodeClip(value: JsonObject): SliceProgress | null {
  const index = countOf(value.index)
  const bytes = decodeSizes(value.bytes)
  return index === null || bytes === null ? null : { kind: "clip", index, bytes }
}

function decodeFailed(value: JsonObject): SliceProgress | null {
  const index = countOf(value.index)
  const reason = textOf(value.reason)
  return index === null || reason === null ? null : { kind: "failed", index, reason }
}

export function decodeSliceProgress(value: JsonValue): SliceProgress | null {
  if (!isJsonObject(value)) return null
  if (value.kind === "clip") return decodeClip(value)
  if (value.kind === "failed") return decodeFailed(value)
  return value.kind === "done" ? { kind: "done" } : null
}

function optionalCount(value: JsonValue | undefined): number | null | undefined {
  return value === null ? null : (countOf(value) ?? undefined)
}

function decodeRecordingLine(value: JsonObject): DataProgress | null {
  const wallAtZeroMs = optionalCount(value.wallAtZeroMs)
  const gameIdInVideo = optionalCount(value.gameIdInVideo)
  return wallAtZeroMs === undefined || gameIdInVideo === undefined
    ? null
    : { kind: "recording", wallAtZeroMs, gameIdInVideo }
}

function decodeEntryLine(value: JsonObject): DataProgress | null {
  const [ptsMs, period, clock] = [countOf(value.ptsMs), countOf(value.period), textOf(value.clock)]
  const playerId = optionalCount(value.playerId)
  const { type, side } = value
  if (ptsMs === null || period === null || clock === null || playerId === undefined) return null
  if ((type !== "goal" && type !== "penalty") || (side !== "home" && side !== "away")) return null
  return { kind: "entry", ptsMs, type, side, period, clock, playerId }
}

export function decodeDataProgress(value: JsonValue): DataProgress | null {
  if (!isJsonObject(value)) return null
  if (value.kind === "recording") return decodeRecordingLine(value)
  if (value.kind === "entry") return decodeEntryLine(value)
  return value.kind === "done" ? { kind: "done" } : null
}
