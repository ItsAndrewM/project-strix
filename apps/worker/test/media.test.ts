import type { Clip } from "@strix/contracts"
/**
 * Clip media routes: the view rendition streamed with byte ranges, and the clip thumbnail generated once and kept.
 */
import { env } from "cloudflare:test"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { Env } from "../src/env.ts"
import { serveThumb, serveView, thumbTimeOf } from "../src/game/media.ts"
import { applySchema, asDev, clearGames, createGame, ORIGIN, postJson, SENT } from "./games.ts"

const SOURCE_URL = "https://video.example.test/game.mp4"

const viewKey = (id: string) => `clips/${id}/0/view.mp4`
const thumbKey = (id: string) => `thumbs/${id}/0.jpg`

const startedGame = async (): Promise<string> => {
  const { id } = await createGame()
  expect((await postJson(`/api/games/${id}/source`, { urls: [SOURCE_URL] })).status).toBe(200)
  vi.spyOn(env.CLASSIFY, "send").mockResolvedValue(SENT)
  expect((await postJson(`/api/games/${id}/start`, { crop: null })).status).toBe(200)
  await vi.waitFor(async () => expect(await env.BUCKET.head(viewKey(id))).not.toBeNull(), {
    timeout: 10_000,
    interval: 25,
  })
  return id
}

const clipOf = (durationMs: number): Clip => ({
  index: 0,
  startMs: 0,
  durationMs,
  renditions: ["model-480", "model-720", "view"],
  state: null,
  stateConfidence: null,
  classification: "pending",
})

const CLIP_0 = clipOf(30_000)

const viewSize = async (id: string): Promise<number> => (await env.BUCKET.head(viewKey(id)))?.size ?? 0

const withoutEmail = (id: string, path: string) =>
  env.GAME.getByName(id).fetch(`https://strix.example.test/api/games/${id}/clips/${path}`)

const mediaAnswering = (
  response: () => Promise<Response>,
  outputs: Array<MediaTransformationOutputOptions> = [],
): MediaBinding => {
  const result: MediaTransformationResult = {
    response,
    media: () => Promise.reject(new Error("the test reads responses only")),
    contentType: () => Promise.resolve("image/jpeg"),
  }
  const output = (options: MediaTransformationOutputOptions) => {
    outputs.push(options)
    return result
  }
  const generator: MediaTransformationGenerator = { output }
  return { input: () => ({ transform: () => generator, output }) }
}

const realEnvWith = (media: MediaBinding): Env => {
  const { FIXTURES: _fixtures, ...real } = env
  return { ...real, MEDIA: media }
}

beforeAll(async () => {
  await applySchema(env.DB)
})

beforeEach(async () => {
  await clearGames(env.DB)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("GET /api/games/:id/clips/:index/view.mp4", () => {
  it("answers a byte range with 206 and its content-range", async () => {
    const id = await startedGame()
    const size = await viewSize(id)
    const response = await asDev(`/api/games/${id}/clips/0/view.mp4`, { headers: { range: "bytes=0-99" } })

    expect(response.status).toBe(206)
    expect(response.headers.get("content-range")).toBe(`bytes 0-99/${size}`)
    expect(response.headers.get("content-length")).toBe("100")
    expect(response.headers.get("content-type")).toBe("video/mp4")
    expect(response.headers.get("accept-ranges")).toBe("bytes")
    expect(response.headers.get("cache-control")).toBe("private, max-age=3600")
    expect((await response.arrayBuffer()).byteLength).toBe(100)
  })

  it("answers an open-ended range from its offset to the end", async () => {
    const id = await startedGame()
    const size = await viewSize(id)
    const response = await asDev(`/api/games/${id}/clips/0/view.mp4`, { headers: { range: "bytes=100-" } })

    expect(response.status).toBe(206)
    expect(response.headers.get("content-range")).toBe(`bytes 100-${size - 1}/${size}`)
    expect((await response.arrayBuffer()).byteLength).toBe(size - 100)
  })

  it("answers a suffix range with the last bytes", async () => {
    const id = await startedGame()
    const size = await viewSize(id)
    const response = await asDev(`/api/games/${id}/clips/0/view.mp4`, { headers: { range: "bytes=-50" } })

    expect(response.status).toBe(206)
    expect(response.headers.get("content-range")).toBe(`bytes ${size - 50}-${size - 1}/${size}`)
    expect((await response.arrayBuffer()).byteLength).toBe(50)
  })

  it("answers the whole clip with 200 when no range is requested", async () => {
    const id = await startedGame()
    const size = await viewSize(id)
    const response = await asDev(`/api/games/${id}/clips/0/view.mp4`)

    expect(response.status).toBe(200)
    expect(response.headers.get("content-length")).toBe(String(size))
    expect(response.headers.get("content-range")).toBeNull()
    expect(response.headers.get("content-type")).toBe("video/mp4")
    expect(response.headers.get("accept-ranges")).toBe("bytes")
    expect(response.headers.get("cache-control")).toBe("private, max-age=3600")
    expect((await response.arrayBuffer()).byteLength).toBe(size)
  })

  it("treats a multi-range request as no range", async () => {
    const id = await startedGame()
    const size = await viewSize(id)
    const response = await asDev(`/api/games/${id}/clips/0/view.mp4`, { headers: { range: "bytes=0-1,5-6" } })

    expect(response.status).toBe(200)
    expect(response.headers.get("content-length")).toBe(String(size))
    expect(response.headers.get("content-range")).toBeNull()
    expect((await response.arrayBuffer()).byteLength).toBe(size)
  })

  it("answers 416 when R2 refuses the range as not satisfiable", async () => {
    const id = await startedGame()
    const size = await viewSize(id)
    vi.spyOn(env.BUCKET, "get").mockRejectedValueOnce(new Error("get: The requested range is not satisfiable (10039)"))
    const request = new Request(`${ORIGIN}/view`, { headers: { range: "bytes=0-9" } })

    const response = await serveView(env, id, 0, request)

    expect(response.status).toBe(416)
    expect(response.headers.get("content-range")).toBe(`bytes */${size}`)
  })

  it("answers 503 and logs it when R2 fails for any other reason", async () => {
    const id = await startedGame()
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined)
    vi.spyOn(env.BUCKET, "get").mockRejectedValueOnce(new Error("get: internal error (10001)"))
    const request = new Request(`${ORIGIN}/view`, { headers: { range: "bytes=0-9" } })

    const response = await serveView(env, id, 0, request)

    expect(response.status).toBe(503)
    expect(consoleError).toHaveBeenCalledWith({
      event: "view-failed",
      gameId: id,
      index: 0,
      cause: "get: internal error (10001)",
    })
  })

  it("answers 416 to a range past the end of the clip", async () => {
    const id = await startedGame()
    const size = await viewSize(id)
    const response = await asDev(`/api/games/${id}/clips/0/view.mp4`, { headers: { range: "bytes=999999999-" } })

    expect(response.status).toBe(416)
    expect(response.headers.get("content-range")).toBe(`bytes */${size}`)
  })

  it("answers 404 to a clip the game does not have", async () => {
    const id = await startedGame()

    expect((await asDev(`/api/games/${id}/clips/7/view.mp4`)).status).toBe(404)
  })

  it("answers 404 to a game that does not exist", async () => {
    expect((await asDev("/api/games/missing/clips/0/view.mp4")).status).toBe(404)
  })

  it("answers 401 without the forwarded email", async () => {
    const id = await startedGame()

    expect((await withoutEmail(id, "0/view.mp4")).status).toBe(401)
  })
})

describe("GET /api/games/:id/clips/:index/thumb.jpg", () => {
  it("generates the thumbnail once, storing it", async () => {
    const id = await startedGame()
    expect(await env.BUCKET.head(thumbKey(id))).toBeNull()

    const response = await asDev(`/api/games/${id}/clips/0/thumb.jpg`)

    expect(response.status).toBe(200)
    expect(response.headers.get("content-type")).toBe("image/jpeg")
    expect(response.headers.get("cache-control")).toBe("private, max-age=3600")
    const jpeg = new Uint8Array(await response.arrayBuffer())
    expect([jpeg[0], jpeg[1], jpeg.at(-2), jpeg.at(-1)]).toEqual([0xff, 0xd8, 0xff, 0xd9])
    expect(await env.BUCKET.head(thumbKey(id))).not.toBeNull()
  })

  it("serves the stored thumbnail on later requests", async () => {
    const id = await startedGame()
    expect((await asDev(`/api/games/${id}/clips/0/thumb.jpg`)).status).toBe(200)
    await env.BUCKET.put(thumbKey(id), new Uint8Array([7]), { httpMetadata: { contentType: "image/jpeg" } })

    const response = await asDev(`/api/games/${id}/clips/0/thumb.jpg`)

    expect(response.status).toBe(200)
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([7])
  })

  it("answers 404 to a clip the game does not have", async () => {
    const id = await startedGame()

    expect((await asDev(`/api/games/${id}/clips/7/thumb.jpg`)).status).toBe(404)
  })

  it("answers 401 without the forwarded email", async () => {
    const id = await startedGame()

    expect((await withoutEmail(id, "0/thumb.jpg")).status).toBe(401)
  })

  it("generates the thumbnail with Media Transformations outside the fixture environment", async () => {
    const id = await startedGame()
    const frame = new Uint8Array([0xff, 0xd8, 0xff, 0xd9])
    const outputs: Array<MediaTransformationOutputOptions> = []
    const media = mediaAnswering(async () => new Response(frame), outputs)
    const response = await serveThumb(realEnvWith(media), id, CLIP_0)

    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([...frame])
    expect(response.status).toBe(200)
    expect(await env.BUCKET.head(thumbKey(id))).not.toBeNull()
    expect(outputs).toEqual([{ mode: "frame", time: "15s", format: "jpg" }])
  })

  it("cuts the thumbnail from the middle of a clip shorter than 30 seconds", async () => {
    const id = await startedGame()
    const outputs: Array<MediaTransformationOutputOptions> = []
    const media = mediaAnswering(async () => new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])), outputs)
    await serveThumb(realEnvWith(media), id, clipOf(7_000))

    expect(outputs).toEqual([{ mode: "frame", time: "3s", format: "jpg" }])
  })

  it("answers 503, logs it and stores nothing when Media Transformations rejects", async () => {
    const id = await startedGame()
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined)

    const response = await serveThumb(realEnvWith(mediaAnswering(() => Promise.reject(new Error("boom")))), id, CLIP_0)

    expect(response.status).toBe(503)
    expect(consoleError).toHaveBeenCalledWith({
      event: "thumb-failed",
      gameId: id,
      index: 0,
      status: null,
      cause: "boom",
    })
    expect(await env.BUCKET.head(thumbKey(id))).toBeNull()
  })

  it("answers 503, logs its status and stores nothing when Media Transformations answers an error", async () => {
    const id = await startedGame()
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined)

    const response = await serveThumb(
      realEnvWith(mediaAnswering(async () => new Response("no frame", { status: 502 }))),
      id,
      CLIP_0,
    )

    expect(response.status).toBe(503)
    expect(consoleError).toHaveBeenCalledWith({
      event: "thumb-failed",
      gameId: id,
      index: 0,
      status: 502,
      cause: "media transformation answered 502",
    })
    expect(await env.BUCKET.head(thumbKey(id))).toBeNull()
  })
})

describe("thumbTimeOf", () => {
  it.each([
    [30_000, "15s"],
    [60_000, "15s"],
    [15_300, "7s"],
    [5_000, "2s"],
    [1_000, "0s"],
  ])("cuts a %i ms clip's thumbnail at %s", (durationMs, time) => {
    expect(thumbTimeOf(durationMs)).toBe(time)
  })
})
