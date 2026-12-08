import { DEFAULT_THRESHOLDS, type Game, TIMING_PRESETS } from "@strix/contracts"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { connectApi } from "../src/api/client.ts"
import { gamesKeys } from "../src/api/games.ts"
import { AppContext } from "../src/app-context.ts"
import { GameBody } from "../src/features/game/game-body.tsx"
import { clip, placedScoresheet } from "./fixtures.ts"

const BASE = "https://strix.example.test"
const VIDEO = "https://video.example.test/game.mp4"

const failedGame: Game = {
  id: "g1",
  name: "Hawks at Eagles",
  home: { name: "Eagles", jersey: "white", roster: [] },
  away: { name: "Hawks", jersey: "black", roster: [] },
  mode: "review",
  level: "junior-pro",
  thresholds: DEFAULT_THRESHOLDS,
  timing: TIMING_PRESETS["junior-pro"],
  status: "failed",
  failure: "no slicer capacity: try again in a few minutes",
  crop: null,
  source: { kind: "url", url: VIDEO },
  durationMs: 75_000,
  createdAt: 0,
  counts: { clips: 0, classified: 0, events: 0, drafts: 0, needs: 0 },
  gamesheet: null,
  videoGameId: null,
}

type Answer = (request: Request) => Response

const renderBody = (game: Game, answer: Answer) => {
  const requests: Array<Request> = []
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const request = new Request(input, init)
    requests.push(request.clone())
    return answer(request)
  })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <AppContext value={{ api: connectApi({ baseUrl: BASE, fetch }) }}>
      <QueryClientProvider client={queryClient}>
        <GameBody game={game} />
      </QueryClientProvider>
    </AppContext>,
  )
  return { requests, queryClient, user: userEvent.setup() }
}

const probing = (request: Request) =>
  request.method === "POST" ? Response.json({ ...failedGame, status: "probing" }) : Response.json([])

afterEach(cleanup)

describe("GameBody", () => {
  it("shows why a game failed and re-sources it from the URL given", async () => {
    const { requests, queryClient, user } = renderBody(failedGame, probing)
    expect(screen.getByRole("alert").textContent).toContain("no slicer capacity: try again in a few minutes")

    await user.type(screen.getByLabelText("Video URLs"), VIDEO)
    await user.click(screen.getByRole("button", { name: "Use this video" }))

    await vi.waitFor(() => expect(queryClient.getQueryData(gamesKeys.one("g1"))).toMatchObject({ status: "probing" }))
    const [request] = requests
    expect(request?.method).toBe("POST")
    expect(request?.url).toBe(`${BASE}/api/games/g1/source`)
    expect(await request?.json()).toEqual({ urls: [VIDEO] })
  })

  it("sends every video URL in order", async () => {
    const { requests, user } = renderBody(failedGame, probing)
    const second = "https://video.example.test/game-2.mp4"

    await user.type(screen.getByLabelText("Video URLs"), `${VIDEO}{Enter}{Enter}${second}`)
    await user.click(screen.getByRole("button", { name: "Use this video" }))

    await vi.waitFor(() => expect(requests).toHaveLength(1))
    expect(await requests[0]?.json()).toEqual({ urls: [VIDEO, second] })
  })

  it("asks for a video source on a created game that has none", () => {
    renderBody({ ...failedGame, status: "created", failure: null, source: null, durationMs: null }, probing)
    expect(screen.getByText("No video yet")).toBeTruthy()
    expect(screen.getByLabelText("Video URLs")).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Open on LiveBarn" })).toBeNull()
  })

  it("points an imported game waiting for video at its time on LiveBarn", () => {
    renderBody(
      {
        ...failedGame,
        mode: "scoresheet",
        status: "created",
        failure: null,
        source: null,
        durationMs: null,
        gamesheet: { gameId: 3073879, seasonId: 15566, surfaceId: "71", scheduledStart: "2026-12-05T18:30:00" },
      },
      probing,
    )
    expect(screen.getByRole("link", { name: "Open on LiveBarn" }).getAttribute("href")).toBe(
      "https://livebarn.com/en/video/71/2026-12-05/18:30",
    )
    expect(screen.getByLabelText("Video URLs")).toBeTruthy()
  })

  it("refuses a URL that isn't http or https without asking the server", async () => {
    const { requests, user } = renderBody(failedGame, probing)
    await user.type(screen.getByLabelText("Video URLs"), "ftp://video.example.test/game.mp4")
    await user.click(screen.getByRole("button", { name: "Use this video" }))

    expect(screen.getByText("Enter an http or https URL")).toBeTruthy()
    expect(requests).toEqual([])
  })

  it("shows the server's refusal of the source", async () => {
    const refusal = Response.json(
      { _tag: "InvalidInput", fieldErrors: [{ path: "url", issue: "invalid" }] },
      { status: 400 },
    )
    const { user } = renderBody(failedGame, () => refusal)
    await user.type(screen.getByLabelText("Video URLs"), VIDEO)
    await user.click(screen.getByRole("button", { name: "Use this video" }))

    expect(await screen.findByText("Check the video URL.")).toBeTruthy()
  })

  it("shows a partial slicing failure above the dashboard", async () => {
    const partial: Game = { ...failedGame, status: "classifying", failure: "2 windows could not be sliced" }
    renderBody(partial, () => Response.json([]))

    expect(screen.getByRole("alert").textContent).toContain("2 windows could not be sliced")
    expect(screen.queryByLabelText("Video URL")).toBeNull()
    expect(await screen.findByText("No clips yet")).toBeTruthy()
  })

  it("shows no failure notice for a game that sliced cleanly", () => {
    renderBody({ ...failedGame, status: "ready", failure: null }, () => Response.json([]))
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("an imported game lists its scoresheet and jumps to a placed event", async () => {
    const imported: Game = { ...failedGame, mode: "scoresheet", status: "ready", failure: null }
    const clips = [0, 1, 2, 3, 4].map((index) => clip(index, "live"))
    const { user } = renderBody(imported, ({ url }) =>
      url.endsWith("/scoresheet") ? Response.json(placedScoresheet) : Response.json(clips),
    )

    const goal = await screen.findByRole("button", { name: /P1 19:50.*Goal.*#9 Sam Reyes.*±30s/ })
    expect(screen.getByText("Not placed").closest("button")).toBeNull()
    expect(screen.queryByRole("region", { name: "Events" })).toBeNull()

    await user.click(goal)
    await vi.waitFor(() =>
      expect(document.querySelector("video")?.getAttribute("src")).toMatch(/\/clips\/4\/view\.mp4$/),
    )
  })

  it("an entry-placed event says within 1 min, and a wrong video is called out", async () => {
    const imported: Game = {
      ...failedGame,
      mode: "scoresheet",
      status: "ready",
      failure: null,
      gamesheet: { gameId: 5001, seasonId: 1001, surfaceId: null, scheduledStart: null },
      videoGameId: 9999,
    }
    const clips = [0, 1, 2, 3, 4].map((index) => clip(index, "live"))
    const entryPlaced = {
      ...placedScoresheet,
      placements: {
        ...placedScoresheet.placements,
        g1: { placed: "entry", videoMs: 55_000, precisionMs: 60_000, clipIndex: 2 },
      },
    } as const
    const answer: Answer = ({ url }) =>
      url.endsWith("/scoresheet") ? Response.json(entryPlaced) : Response.json(clips)
    const { user } = renderBody(imported, answer)

    const goal = await screen.findByRole("button", { name: /P1 19:50.*Goal.*within 1 min/ })
    expect((await screen.findByRole("alert")).textContent).toBe("This video is GameSheet game 9999, not this game.")

    await user.click(goal)
    await vi.waitFor(() =>
      expect(document.querySelector("video")?.getAttribute("src")).toMatch(/\/clips\/2\/view\.mp4$/),
    )

    cleanup()
    renderBody({ ...imported, videoGameId: 5001 }, answer)
    await screen.findByRole("button", { name: /within 1 min/ })
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("keeps the clip picked from the scoresheet when an event shortcut is pressed", async () => {
    const imported: Game = { ...failedGame, mode: "scoresheet", status: "ready", failure: null }
    const clips = [0, 1, 2, 3, 4].map((index) => clip(index, "live"))
    const { user } = renderBody(imported, ({ url }) =>
      url.endsWith("/scoresheet") ? Response.json(placedScoresheet) : Response.json(clips),
    )

    await user.click(await screen.findByRole("button", { name: /P1 19:50.*Goal/ }))
    await user.keyboard("k")

    expect(document.querySelector("video")?.getAttribute("src")).toMatch(/\/clips\/4\/view\.mp4$/)
  })
})
