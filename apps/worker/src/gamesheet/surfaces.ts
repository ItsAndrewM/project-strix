import { Schema } from "effect"
/**
 * LiveBarn surface ids from GameSheet's Firestore. `surfacesFor` never rejects: any failure is logged as an outage and
 * answered as `unavailable`, so a caller can show "Surface unknown" instead of failing. Each lookup signs one
 * service-account JWT and exchanges it for a token; tokens are not cached.
 */
import { importPKCS8, SignJWT } from "jose"
import type { Env } from "../env.ts"
import { logOutage, messageOf } from "../logs.ts"

export type Surfaces =
  | { readonly kind: "ok"; readonly ids: ReadonlyMap<number, string> }
  | { readonly kind: "unavailable" }

export type SurfaceLookup = (gameIds: ReadonlyArray<number>) => Promise<Surfaces>

const TOKEN_URL = "https://oauth2.googleapis.com/token"
const SCOPE = "https://www.googleapis.com/auth/datastore"
const BATCH_SIZE = 100
const SURFACE_ID = /^[1-9]\d*$/

const FIXTURE_IDS: ReadonlyMap<number, string> = new Map([[5001, "771"]])

const SurfaceValue = Schema.Struct({
  stringValue: Schema.optional(Schema.String),
  integerValue: Schema.optional(Schema.String),
})
const BatchGetBody = Schema.Array(
  Schema.Struct({
    found: Schema.optional(
      Schema.Struct({
        name: Schema.String,
        fields: Schema.optional(
          Schema.Struct({
            data: Schema.optional(
              Schema.Struct({
                mapValue: Schema.optional(
                  Schema.Struct({
                    fields: Schema.optional(Schema.Struct({ broadcasterSurfaceId: Schema.optional(SurfaceValue) })),
                  }),
                ),
              }),
            ),
          }),
        ),
      }),
    ),
  }),
)
const TokenBody = Schema.Struct({ access_token: Schema.String })

interface Settings {
  readonly projectId: string
  readonly clientEmail: string
  readonly privateKey: string
}

const settingsOf = (env: Env): Settings | undefined => {
  const { FIRESTORE_PROJECT_ID, FIRESTORE_CLIENT_EMAIL, FIRESTORE_PRIVATE_KEY } = env
  if (
    FIRESTORE_PROJECT_ID === undefined ||
    FIRESTORE_CLIENT_EMAIL === undefined ||
    FIRESTORE_PRIVATE_KEY === undefined
  ) {
    return undefined
  }
  return {
    projectId: FIRESTORE_PROJECT_ID,
    clientEmail: FIRESTORE_CLIENT_EMAIL,
    privateKey: FIRESTORE_PRIVATE_KEY.replaceAll("\\n", "\n"),
  }
}

const accessToken = async (settings: Settings): Promise<string> => {
  const key = await importPKCS8(settings.privateKey, "RS256")
  const assertion = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: "RS256" })
    .setIssuer(settings.clientEmail)
    .setSubject(settings.clientEmail)
    .setAudience(TOKEN_URL)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(key)
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  })
  if (!response.ok) throw new Error(`token exchange answered ${response.status}`)
  return Schema.decodeUnknownSync(TokenBody)(await response.json()).access_token
}

type FoundDocument = NonNullable<(typeof BatchGetBody.Type)[number]["found"]>

const rawSurfaceOf = (found: FoundDocument): string | undefined => {
  const value = found.fields?.data?.mapValue?.fields?.broadcasterSurfaceId
  return (value?.stringValue ?? value?.integerValue)?.trim()
}

const surfaceEntry = (found: FoundDocument): readonly [number, string] | undefined => {
  const surfaceId = rawSurfaceOf(found)
  const gameId = Number.parseInt(found.name.split("/").at(-1) ?? "", 10)
  if (surfaceId === undefined || Number.isNaN(gameId) || !SURFACE_ID.test(surfaceId)) return undefined
  return [gameId, surfaceId]
}

const batchGet = async (
  settings: Settings,
  token: string,
  gameIds: ReadonlyArray<number>,
): Promise<ReadonlyArray<readonly [number, string]>> => {
  const database = `projects/${settings.projectId}/databases/(default)`
  const response = await fetch(`https://firestore.googleapis.com/v1/${database}/documents:batchGet`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      documents: gameIds.map((id) => `${database}/documents/games/${id}`),
      mask: { fieldPaths: ["data.broadcasterSurfaceId"] },
    }),
  })
  if (!response.ok) throw new Error(`firestore answered ${response.status}`)
  const body = Schema.decodeUnknownSync(BatchGetBody)(await response.json())
  return body.flatMap(({ found }) => {
    const entry = found === undefined ? undefined : surfaceEntry(found)
    return entry === undefined ? [] : [entry]
  })
}

const lookupIn = async (settings: Settings, gameIds: ReadonlyArray<number>): Promise<Surfaces> => {
  const token = await accessToken(settings)
  const batches: Array<ReadonlyArray<number>> = []
  for (let start = 0; start < gameIds.length; start += BATCH_SIZE) {
    batches.push(gameIds.slice(start, start + BATCH_SIZE))
  }
  const results = await Promise.all(batches.map((batch) => batchGet(settings, token, batch)))
  return { kind: "ok", ids: new Map(results.flat()) }
}

export const surfacesFor =
  (env: Env): SurfaceLookup =>
  async (gameIds) => {
    if (env.FIXTURES === "1") {
      return env.FIXTURES_NO_SURFACES === "1" ? { kind: "unavailable" } : { kind: "ok", ids: FIXTURE_IDS }
    }
    const settings = settingsOf(env)
    if (settings === undefined) return { kind: "unavailable" }
    try {
      return await lookupIn(settings, gameIds)
    } catch (cause) {
      logOutage("surfaces-unavailable", "surfaces", messageOf(cause))
      return { kind: "unavailable" }
    }
  }
