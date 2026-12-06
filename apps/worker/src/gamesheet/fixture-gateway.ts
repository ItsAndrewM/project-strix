/**
 * The fixture gateway transport. It answers with the committed raw gateway JSON (season 1001 with games 5001 and
 * 5002, and the detail of game 5001) and nothing else; `gatewayOver` decodes and maps it exactly as it does a real
 * response. Every other season is empty and every other game is a 404.
 */
import game5001 from "../../fixtures/gateway/game-5001.json"
import season1001 from "../../fixtures/gateway/season-1001.json"
import type { GatewayTransport } from "./gateway.ts"

const EMPTY_SEASON = { status: "success", data: [] }

export const fixtureTransport: GatewayTransport = async (path) => {
  const url = new URL(path, "https://fixture.invalid")
  if (url.pathname === "/completed-games/v4") {
    const season = url.searchParams.get("filter[seasons]")
    return { status: 200, body: season === "1001" ? season1001 : EMPTY_SEASON }
  }
  if (url.pathname === "/games/5001/game-detail/v4") return { status: 200, body: game5001 }
  return { status: 404, body: null }
}
