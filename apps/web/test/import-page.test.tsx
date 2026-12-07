import { DEFAULT_THRESHOLDS, type Game, type SeasonGamesPage, TIMING_PRESETS } from "@strix/contracts"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { connectApi } from "../src/api/client.ts"
import { AppContext } from "../src/app-context.ts"
import { ImportPage } from "../src/features/import/import-page.tsx"

const BASE = "https://strix.example.test"
const LIVEBARN = "https://livebarn.com/en/video/771/2026-11-14/19:30"

const pageOf = (surfaces: SeasonGamesPage["surfaces"]): SeasonGamesPage => ({
  games: [
    {
      gamesheetGameId: 5001,
      scheduledStart: "2026-11-14T19:30:00",
      home: "Ridge Owls",
      away: "Harbour Seals",
      homeScore: 0,
      awayScore: 1,
      surfaceId: surfaces === "ok" ? "771" : null,
      livebarnUrl: surfaces === "ok" ? LIVEBARN : null,
      strixGameId: null,
    },
    {
      gamesheetGameId: 5002,
      scheduledStart: "2026-11-15T14:00:00",
      home: "Lake Otters",
      away: "Pine Wolves",
      homeScore: 3,
      awayScore: 2,
      surfaceId: null,
      livebarnUrl: null,
      strixGameId: null,
    },
  ],
  nextOffset: null,
  surfaces,
})

const imported: Game = {
  id: "g-imported",
  name: "Harbour Seals at Ridge Owls",
  home: { name: "Ridge Owls", jersey: "white", roster: [] },
  away: { name: "Harbour Seals", jersey: "red", roster: [] },
  mode: "scoresheet",
  level: "junior-pro",
  thresholds: DEFAULT_THRESHOLDS,
  timing: TIMING_PRESETS["junior-pro"],
  status: "created",
  failure: null,
  crop: null,
  source: null,
  durationMs: null,
  createdAt: 0,
  counts: { clips: 0, classified: 0, events: 0, drafts: 0, needs: 0 },
  gamesheet: { gameId: 5001, seasonId: 1001, surfaceId: "771", scheduledStart: null },
  videoGameId: null,
}

type Answer = (request: Request) => Response

const renderImport = async (surfaces: SeasonGamesPage["surfaces"], answer?: Answer) => {
  const posted: Array<unknown> = []
  const requests: Array<Request> = []
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const request = new Request(input, init)
    if (request.method === "POST") {
      posted.push(await request.json())
      return Response.json(imported)
    }
    requests.push(request)
    return answer === undefined ? Response.json(pageOf(surfaces)) : answer(request)
  })
  const rootRoute = createRootRoute({ component: Outlet })
  const router = createRouter({
    history: createMemoryHistory({ initialEntries: ["/import"] }),
    routeTree: rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: "/import", component: ImportPage }),
      createRoute({ getParentRoute: () => rootRoute, path: "/games/$gameId", component: () => <p>Game page</p> }),
    ]),
  })
  await router.load()
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <AppContext value={{ api: connectApi({ baseUrl: BASE, fetch }) }}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </AppContext>,
  )
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText("Season id"), "1001")
  await user.click(screen.getByRole("button", { name: "Show games" }))
  return { posted, requests, router, user }
}

const rowOf = (text: string) => {
  const row = screen.getByText(text).closest("li")
  if (row === null) throw new Error(`no row for ${text}`)
  return within(row)
}

afterEach(cleanup)

describe("ImportPage", () => {
  it("lists a season's games and imports one", async () => {
    const { posted, router, user } = await renderImport("ok")
    const first = rowOf("Harbour Seals at Ridge Owls")
    await first.findByText("Surface")
    expect(first.getByRole("link", { name: "Open on LiveBarn" }).getAttribute("href")).toBe(LIVEBARN)
    const second = rowOf("Pine Wolves at Lake Otters")
    expect(second.getByText("No surface")).toBeTruthy()
    expect(second.queryByRole("link", { name: "Open on LiveBarn" })).toBeNull()

    await user.click(first.getByRole("button", { name: "Import" }))
    await user.type(await screen.findByLabelText("Home jersey"), "white")
    await user.type(screen.getByLabelText("Away jersey"), "red")
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Import" }))

    await waitFor(() => expect(router.state.location.pathname).toBe("/games/g-imported"))
    expect(posted).toEqual([{ gamesheetGameId: 5001, homeJersey: "white", awayJersey: "red", level: "junior-pro" }])
  })

  it("says when surfaces could not be checked", async () => {
    await renderImport("unavailable")
    await screen.findByText("Harbour Seals at Ridge Owls")
    expect(screen.getAllByText("Surface unknown")).toHaveLength(2)
  })

  it("keeps the loaded games when loading more fails and offers a retry", async () => {
    const answer: Answer = (request) => {
      const offset = new URL(request.url).searchParams.get("offset")
      if (offset === "50") return new Response("boom", { status: 500 })
      return Response.json({ ...pageOf("ok"), games: pageOf("ok").games.slice(0, 1), nextOffset: 50 })
    }
    const { requests, user } = await renderImport("ok", answer)
    await user.click(await screen.findByRole("button", { name: "Load more" }))
    await screen.findByRole("alert")
    expect(screen.getByText("Harbour Seals at Ridge Owls")).toBeTruthy()
    const before = requests.filter((request) => request.url.includes("offset=50")).length
    await user.click(screen.getByRole("button", { name: "Retry" }))
    await waitFor(() =>
      expect(requests.filter((request) => request.url.includes("offset=50"))).toHaveLength(before + 1),
    )
  })
})
