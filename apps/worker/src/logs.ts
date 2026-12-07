import type { Refusal } from "./access.ts"

export type Refused = Refusal | "service-token" | "not-json" | "no-forwarded-email" | "foreign-origin"

export type Outage =
  | "keys-unavailable"
  | "index-unavailable"
  | "game-unavailable"
  | "gateway-unavailable"
  | "surfaces-unavailable"
  | "planner-unavailable"
  | "questions-unavailable"

export interface DefectContext {
  readonly route: string
  readonly gameId: string | null
}

export const routeOf = (method: string, url: string): string => `${method} ${new URL(url).pathname}`

export const logRefusal = (route: string, reason: Refused): void => {
  console.warn({ event: "refused", reason, route })
}

export const logOutage = (event: Outage, route: string, cause: string): void => {
  console.error({ event, route, cause })
}

export const logDefect = (context: DefectContext): void => {
  console.error({ event: "defect", ...context })
}

export const messageOf = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause))

export const logRangeFailure = (gameId: string, rangeIndex: number, cause: unknown): void => {
  console.error({ event: "range-failed", gameId, rangeIndex, cause: messageOf(cause) })
}

export const logRangeRetry = (gameId: string, rangeIndex: number, strikes: number, cause: unknown): void => {
  console.warn({ event: "range-retried", gameId, rangeIndex, strikes, cause: messageOf(cause) })
}

export const logRangeResumed = (gameId: string, rangeIndex: number, windows: number): void => {
  console.warn({ event: "range-resumed", gameId, rangeIndex, windows })
}

export const logEnqueueFailure = (gameId: string, clipIndex: number, cause: unknown): void => {
  console.error({ event: "enqueue-failed", gameId, clipIndex, cause: messageOf(cause) })
}

export const logWindowFailure = (gameId: string, index: number, reason: string): void => {
  console.error({ event: "window-failed", gameId, index, reason })
}

export const logIndexFailure = (gameId: string, cause: unknown): void => {
  console.error({ event: "index-failed", gameId, cause: messageOf(cause) })
}

export const logSheetIndexFailure = (gameId: string, cause: unknown): void => {
  console.error({ event: "sheet-index-failed", gameId, cause: messageOf(cause) })
}

export const logClassifyFailure = (gameId: string, clipIndex: number, attempts: number, cause: unknown): void => {
  console.error({ event: "classify-failed", gameId, clipIndex, attempts, cause: messageOf(cause) })
}

export const logThumbFailure = (gameId: string, index: number, status: number | null, cause: unknown): void => {
  console.error({ event: "thumb-failed", gameId, index, status, cause: messageOf(cause) })
}

export const logViewFailure = (gameId: string, index: number, cause: unknown): void => {
  console.error({ event: "view-failed", gameId, index, cause: messageOf(cause) })
}

export const logClassificationFailure = (gameId: string, clipIndex: number, reason: string): void => {
  console.error({ event: "classification-failed", gameId, clipIndex, reason })
}

export const logShotsUnreadable = (id: string, cause: string): void => {
  console.warn({ event: "shots-unreadable", id, cause })
}

export const logDataRetry = (gameId: string, recordingIndex: number, cause: unknown): void => {
  console.warn({ event: "data-retried", gameId, recordingIndex, cause: messageOf(cause) })
}

export const logDataFailure = (gameId: string, recordingIndex: number, cause: unknown): void => {
  console.error({ event: "data-failed", gameId, recordingIndex, cause: messageOf(cause) })
}
