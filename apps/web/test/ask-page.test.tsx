import type { Answer, AnswerRow, AskedQuestion, Clip } from "@strix/contracts"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { cleanup, render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"
import { connectApi } from "../src/api/client.ts"
import { AppContext } from "../src/app-context.ts"
import { AskPage } from "../src/features/ask/ask-page.tsx"

const BASE = "https://strix.example.test"

const placedRow: AnswerRow = {
  gameId: "g1",
  gameName: "Harbour Seals at Ridge Owls",
  date: "2026-11-14T19:30:00",
  period: 2,
  clock: "08:41",
  team: "Harbour Seals",
  text: "#9 Sam Reed (Harbour Seals) scored",
  videoMs: 130_000,
  precisionMs: 2_000,
  clipIndex: 4,
  placed: "anchor",
}

const unplacedRow: AnswerRow = {
  ...placedRow,
  gameId: "g2",
  gameName: "Pine Wolves at Lake Otters",
  date: null,
  period: 3,
  clock: "01:05",
  text: "#9 Sam Reed (Harbour Seals) scored again",
  videoMs: null,
  precisionMs: null,
  clipIndex: null,
  placed: "none",
}

const answerWith = (rows: ReadonlyArray<AnswerRow>, period: number | null): Answer => ({
  plan: {
    event: "goals",
    playerNumber: 9,
    team: null,
    lastGames: null,
    period,
    strength: null,
    infraction: null,
  },
  unsure: ["games"],
  count: rows.length,
  rows,
  gamesInScope: 3,
  notes: [],
  options: { teams: ["Harbour Seals", "Ridge Owls"], numbers: [4, 9], infractions: ["Tripping"] },
})

const recent: AskedQuestion = {
  id: "q1",
  text: "goals by 9",
  plan: answerWith([], null).plan,
  by: "coach@example.test",
  at: 1,
}

const clip: Clip = {
  index: 4,
  startMs: 100_000,
  durationMs: 25_000,
  renditions: ["model-480", "view"],
  state: "live",
  stateConfidence: 90,
  classification: "done",
}

const renderAsk = (rows: ReadonlyArray<AnswerRow>) => {
  const requests: Array<{ readonly method: string; readonly path: string; readonly body: unknown }> = []
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const request = new Request(input, init)
    const { pathname } = new URL(request.url)
    const body: unknown = request.method === "POST" ? await request.json() : null
    requests.push({ method: request.method, path: pathname, body })
    if (pathname === "/api/answers") return Response.json(answerWith(rows.slice(0, 1), 3))
    if (pathname === "/api/questions")
      return request.method === "POST" ? Response.json(answerWith(rows, null)) : Response.json([recent])
    return Response.json([clip])
  })
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <AppContext value={{ api: connectApi({ baseUrl: BASE, fetch }) }}>
      <QueryClientProvider client={queryClient}>
        <AskPage />
      </QueryClientProvider>
    </AppContext>,
  )
  return { requests, user: userEvent.setup() }
}

const ask = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.type(screen.getByLabelText("Question"), "goals by 9")
  await user.click(screen.getByRole("button", { name: "Ask" }))
  await screen.findByText(placedRow.text)
}

const chip = (label: string) => screen.getByLabelText(label)

afterEach(cleanup)

describe("AskPage", () => {
  it("asks a question, edits a chip and plays a row", async () => {
    const { requests, user } = renderAsk([placedRow, unplacedRow])
    await ask(user)

    expect(chip("Player")).toHaveProperty("value", "9")
    expect(within(chip("Games").closest("div") ?? document.body).getByText("Check this")).toBeTruthy()
    expect(screen.getByText("2 goals")).toBeTruthy()
    expect(screen.getByText("3 games in Strix")).toBeTruthy()
    expect(screen.getByText(unplacedRow.text)).toBeTruthy()
    expect(await screen.findByRole("button", { name: recent.text })).toHaveProperty("disabled", false)

    await user.selectOptions(chip("Period"), "3")
    await screen.findByText("1 goal")
    const edited = requests.filter(({ path, method }) => path === "/api/answers" && method === "POST")
    expect(edited).toHaveLength(1)
    expect(edited[0]?.body).toEqual({ plan: { ...answerWith([], 3).plan } })
    expect(requests.filter(({ path, method }) => path === "/api/questions" && method === "POST")).toHaveLength(1)

    await user.click(screen.getByText(placedRow.text))
    await waitFor(() => expect(document.querySelector("video")?.getAttribute("src")).toMatch(/\/clips\/4\/view\.mp4$/u))
    const video = document.querySelector("video")
    video?.dispatchEvent(new Event("loadedmetadata"))
    expect(video?.currentTime).toBe(18)
  })

  it("an unplaced row cannot be played", async () => {
    const { user } = renderAsk([placedRow, unplacedRow])
    await ask(user)
    const row = screen.getByText(unplacedRow.text).closest("li")
    expect(row?.textContent).toContain("Not placed")
    expect(within(row ?? document.body).queryByRole("button")).toBeNull()
  })
})
