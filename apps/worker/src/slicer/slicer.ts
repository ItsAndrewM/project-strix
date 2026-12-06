/**
 * The fixture slicer inlines its clips, so it is imported only when the fixture environment asks for it and production
 * cold starts never parse those bytes.
 */
import type { Env } from "../env.ts"
import type { DataProgress, DataRequest, ProbeRequest, ProbeResult, SliceProgress, SliceRequest } from "./protocol.ts"
import { containerSlicer } from "./slicer-container.ts"

export interface Slicer {
  probe(req: ProbeRequest): Promise<ProbeResult>
  data(req: DataRequest, onProgress: (p: DataProgress) => Promise<void>): Promise<void>
  slice(req: SliceRequest, onProgress: (p: SliceProgress) => Promise<void>): Promise<void>
}

export const slicerFor = async (env: Env, gameId: string, slot: number): Promise<Slicer> => {
  if (env.FIXTURES !== "1") return containerSlicer(env.SLICER, gameId, slot)
  const { fixtureFailuresOf, fixtureSlicer } = await import("./fixture-slicer.ts")
  return fixtureSlicer(env.BUCKET, fixtureFailuresOf(env))
}
