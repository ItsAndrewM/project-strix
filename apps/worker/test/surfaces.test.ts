import { env } from "cloudflare:test"
import { exportPKCS8, generateKeyPair } from "jose"
import { afterEach, describe, expect, it, vi } from "vitest"
import { surfacesFor } from "../src/gamesheet/surfaces.ts"

const TOKEN_URL = "https://oauth2.googleapis.com/token"
const BATCH_GET_URL = "https://firestore.googleapis.com/v1/projects/strix-test/databases/(default)/documents:batchGet"
const DOCUMENTS = "projects/strix-test/databases/(default)/documents/games"

const { privateKey } = await generateKeyPair("RS256", { extractable: true })
const pem = await exportPKCS8(privateKey)

const lookup = surfacesFor({
  ...env,
  FIXTURES: undefined,
  FIRESTORE_PROJECT_ID: "strix-test",
  FIRESTORE_CLIENT_EMAIL: "strix@strix-test.iam.gserviceaccount.com",
  FIRESTORE_PRIVATE_KEY: pem.replaceAll("\n", "\\n"),
})

const surfaceDocument = (gameId: number, surfaceId: string) => ({
  found: {
    name: `${DOCUMENTS}/${gameId}`,
    fields: { data: { mapValue: { fields: { broadcasterSurfaceId: { stringValue: surfaceId } } } } },
  },
  readTime: "2026-12-06T00:00:00Z",
})

const stubFetch = (batchGet: () => Response) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url === TOKEN_URL) return Response.json({ access_token: "t", expires_in: 3599, token_type: "Bearer" })
    if (url === BATCH_GET_URL) return batchGet()
    throw new Error(`unexpected fetch ${url}`)
  })

afterEach(() => {
  vi.restoreAllMocks()
})

describe("the LiveBarn surface lookup", () => {
  it("reads surface ids for the games that have one", async () => {
    stubFetch(() =>
      Response.json([
        surfaceDocument(5001, "771"),
        { missing: `${DOCUMENTS}/5002`, readTime: "2026-12-06T00:00:00Z" },
        surfaceDocument(5003, "abc"),
      ]),
    )
    const result = await lookup([5001, 5002, 5003])
    expect(result).toEqual({ kind: "ok", ids: new Map([[5001, "771"]]) })
  })

  it("answers unavailable when Firestore fails", async () => {
    stubFetch(() => new Response("down", { status: 503 }))
    await expect(lookup([5001])).resolves.toEqual({ kind: "unavailable" })
  })
})
