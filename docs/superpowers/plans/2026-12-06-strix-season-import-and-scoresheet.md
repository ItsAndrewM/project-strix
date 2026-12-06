# Strix season import and scoresheet clips: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in user enters a GameSheet season id, sees that season's finished games with a Surface badge and a LiveBarn link, imports one, adds its video by hand, and gets every scoresheet goal and penalty as a clip they can jump to.

**Architecture:** The Worker reads GameSheet's Data Gateway (season games, game detail) and Firestore (LiveBarn surface ids) behind two small interfaces with fixture versions for the `local` environment. An imported game is a normal Strix game in a new `scoresheet` mode: its `GameDO` stores immutable scoresheet snapshots, pass 1 runs as today, and its goals and penalties are used only as anchors. Pure domain code matches anchors to scoresheet events in order and interpolates between them; the placement is computed on read.

**Tech Stack:** As the first plan: TypeScript, Effect 4 (Schema, HttpApi), Cloudflare Workers, Durable Objects (SQLite), D1, `jose`, React 19, TanStack Router and Query, Tailwind v4, shadcn on Base UI, vitest 4 with `@cloudflare/vitest-plugin`, Testing Library on happy-dom.

**Spec:** `docs/superpowers/specs/2026-12-06-strix-game-questions-design.md`. This plan implements build-order steps 0 to 2. The dictionary, moments, the ask page, on-demand scans and moment verdicts (steps 3 to 7) are later plans, written after the spike in Task 0 reports, because the spike can change the player step and the thresholds. Reading score frames out of the video is also left for after the spike: it is only worth building if downloaded recordings keep them, and it would feed `placeSheet` as one more source of anchors.

## Global Constraints

- "Tests pass" means `pnpm lint && pnpm typecheck && pnpm test && pnpm build` all exit 0.
- Work on branch `feature/season-import` from `main`. Commit after every task with a conventional message. Git identity is the repo's local config (`ItsAndrewM`).
- Before writing, changing or deleting any test, load the `test-admission` skill. The test plan below is its table for this plan; a new test idea goes into that table first. Before writing React code, load `react-code-standards` and `react-use-effect-guard`.
- No comments in code except a top-of-file JSDoc block where a file needs explanation, and `// SAFETY:` lines the lint rule requires.
- `@strix/domain` imports nothing from the workspace and no framework. `@strix/contracts` imports `@strix/domain` and `effect` only. `Schema.Number` and `Schema.NumberFromString` are banned; use `Schema.Int` or `Schema.Finite`.
- Effect 4 Schema API names are taken from the installed package's types and the existing files in `packages/contracts/src`, not from memory.
- GameSheet `clockTime` is time remaining in the period (it counts down). Only `elapsedInPeriodSec` in `packages/domain/src/clock.ts` knows this. Task 0 checks it against real video.
- Periods: GameSheet `"1"`, `"2"`, `"3"` are 1 to 3; `"ot_N"` is `3 + N`. Any other period value (a shootout) is not a clock event and is left out of the snapshot.
- Mode `scoresheet` is set only by import. The create-game form offers `auto` and `review` only.
- Scoresheet snapshots are never edited. Refresh stores a new one; reads use the newest.
- Fixtures contain invented teams, names and ids only. No file copied from a GameSheet or LiveBarn repo is committed.
- New Worker settings: var `DATA_GATEWAY_URL`; secrets `DATA_GATEWAY_API_KEY`, `FIRESTORE_PROJECT_ID`, `FIRESTORE_CLIENT_EMAIL`, `FIRESTORE_PRIVATE_KEY`. All optional in `Env`; the `local` environment sets none and uses fixtures (`FIXTURES=1`).
- LiveBarn link: `https://livebarn.com/en/video/{surfaceId}/{YYYY-MM-DD}/{HH:mm}`, date and time taken as written from the game's venue-local scheduled start.
- Copy, exact: badges `Surface`, `No surface`, `Surface unknown`; link `Open on LiveBarn`; link `In Strix`; button `Import`; placement text `±{n}s`, `approx. ±{n}s`, `Not placed`.

## Test plan (test-admission)

| # | Use case | Triggered by | Level | Break it catches | Evidence |
|---|---|---|---|---|---|
| T1 | A game stored before this change still loads, with no GameSheet link | reading any existing row in D1 or a Durable Object | Integration (contracts decode) | every old game failing to decode | data in a DB row written by the old shape |
| T2 | Scoresheet events get video times from matching model sightings, an in-between time when bracketed in a period, and none otherwise | `GET /games/:id/scoresheet` on a classified game | Unit, table-driven (`placeSheet`) | wrong pairing, wrong interpolation, a false sighting shifting later events | main path; spec names "between" and "unmatched"; non-obvious matching logic |
| T3 | A Data Gateway game detail becomes a scoresheet snapshot | import and refresh | Integration (`gatewayFor(env).gameDetail`, `fetch` stubbed) | wrong period, team, player or clock on a scoresheet event; a crash on null scorer or shootout rows | main path; the rest is API response data (trust boundary) |
| T4 | Surface ids are read from Firestore, and a Firestore failure does not fail the caller | season list, import | Integration (`surfacesFor(env)`, `fetch` stubbed) | wrong or junk ids shown as a surface; the season list failing when Firestore is down | main path; API response data; external failure with a real branch |
| T5 | The season list shows each game's teams, score, surface, LiveBarn link and whether it is already in Strix | `GET /api/seasons/:seasonId/games` | Integration (`routeApi`) | wrong link slot or date, missing in-Strix mark, list lost when surfaces are unavailable | main path; spec names both badges' states |
| T6 | Importing a game creates one scoresheet-mode game with rosters and surface; importing it again returns the same game; an unknown id is not found | `POST /api/imports` | Integration (`routeApi`) | duplicate games, wrong rosters, a 500 on a bad id | main path; spec ("marks games already in Strix"); user input |
| T7 | An imported game's event list is empty, and its scoresheet read carries placements once clips are classified | game page of an imported game | Integration (the game's HTTP API, as `game-http.test.ts`) | model anchors shown as events beside the scoresheet; placements never appearing | main path; spec anti-goal |
| T8 | Refresh stores a new snapshot and reads return the newest | "Refresh scoresheet" | Integration (same) | a stale or overwritten snapshot | main path |
| T9 | Entering a season id lists its games with badges and links, and Import creates the game and opens it | `/import` | Integration (rendered page, API mocked) | wrong badge for a surface state, import not sent or not navigated | main path |
| T10 | An imported game's page lists scoresheet events; a placed row jumps to its clip; an unplaced row says so | `/games/$gameId` in scoresheet mode | Integration (rendered `GameBody`, as `game-body.test.tsx`) | event list shown for a scoresheet game, jump to the wrong clip | main path; spec ("not placed") |

Left untested: the whole flow in a real browser (end-to-end tests are added on request), service-account token signing against Google, the fixture gateway and wiring, the spike, and docs.

## Review Focus

1. A game created before this change has no `gamesheet` key in its stored JSON; it must load with `gamesheet: null`. T1, Task 1.
2. A gateway game detail with a null scorer, a penalty with a null player id, an overtime goal and a shootout row must produce a snapshot, with the shootout row left out. T3, Task 3.
3. Firestore down or its credentials unset: the season list still returns its games, with `surfaces: "unavailable"`. T4 and T5, Tasks 4 and 5.
4. The same GameSheet game imported twice gives one Strix game. T6, Task 5.
5. A model sighting with no scoresheet counterpart (a false goal) must not shift the anchors of later events. T2, Task 2.

---

### Task 0: Spike on one real LiveBarn game (throwaway, needs Andrew)

Not test-driven and never merged: the branch `spike/livebarn-clef` is deleted after. Only the results document lands on `main`. Tasks 1 to 8 do not wait for it; the later plans do.

**Files:**
- Create (on the spike branch only): `spike/ask.ts`, `spike/labels.json`
- Create (on `main`): `docs/superpowers/specs/2026-12-06-spike-results.md`

- [ ] **Step 1: Andrew supplies the game.** One finished game from a season with LiveBarn video: its GameSheet game id, and its LiveBarn recordings downloaded while signed in to LiveBarn, one download per feed offered.
- [ ] **Step 2: Look for score frames.** Run `ffprobe -v error -show_streams -of json <file>` on each download and record every stream that is not video or audio. Record yes or no.
- [ ] **Step 3: Run the game through deployed Strix.** Join the recordings, upload and mint a URL as `docs/runbooks/source-video.md` describes, create an `auto` game, let pass 1 finish. Against the GameSheet box score, record how many scoresheet goals and penalties have a Strix event of the same type and team in the same order. For one goal, compare its `clockTime` with the scoreboard in the video and record whether the clock counts down.
- [ ] **Step 4: Andrew labels 20 ten-second windows.** Ten with a net-front clear by a player whose number he can name, five with a body check, five with neither. Cut each at 720p: `ffmpeg -ss <start> -t 10 -i game.mp4 -vf scale=1280:720 -c:v libx264 -c:a aac -b:a 64k -ac 1 w<n>.mp4`. Write `spike/labels.json` as `[{ "file", "play": "net_front_clear" | "body_check" | "none", "team": "home" | "away", "number" }]`.
- [ ] **Step 5: Ask Clef.** `spike/ask.ts` posts each window to `https://api.cloudflare.com/client/v4/accounts/6624f09210327baade61004af0d9be84/ai/run/@cf/cloudflare/clef-omni` with the request body `apps/worker/src/classify/clef.ts` builds, and four questions: `net_front_clear` and `body_check` (yes/no, descriptions written with Andrew), `team` (pick-one, home or away by jersey), `who` (pick-one over that team's lineup numbers plus `cannot_tell`). It prints one row per window: label, each probability, the `who` choice and its confidence.
- [ ] **Step 6: Write the results.** `docs/superpowers/specs/2026-12-06-spike-results.md` with: score frames in downloads (yes or no, per feed); clock direction; anchors matched out of scoresheet events; per play, hits and false alarms at 40 and at 60; `who` right, wrong and `cannot_tell` at 70 and above; which feed read best; and a recommendation on the player step. Commit that file to `main`.

---

### Task 1: Contracts for scoresheets, season games and the scoresheet mode

**Files:**
- Create: `packages/contracts/src/scoresheet.ts`
- Modify: `packages/contracts/src/game.ts`, `packages/contracts/src/api.ts`, `packages/contracts/src/index.ts`
- Modify: `apps/web/src/features/games/constants.ts`, `apps/web/src/features/games/mode-field.tsx`, `apps/worker/test/games.ts` (the `gameAt` helper)
- Test: `packages/contracts/test/game.test.ts`

**Interfaces:**
- Produces, in `game.ts`: `ManualMode = Literals(["auto", "review"])`; `Mode = Literals(["auto", "review", "scoresheet"])`; `NewGame.mode: ManualMode`; `GamesheetLink = Struct({ gameId: Int, seasonId: Int, surfaceId: NullOr(String) })`; `Game.gamesheet`, which decodes to `GamesheetLink | null` and to `null` when the key is absent.
- Produces, in `scoresheet.ts` (all Effect Schema, exported with their types):

```ts
Clock            // string, mm:ss, e.g. "11:55"
SheetPlayer      = { id: Int, number: NullOr(JerseyNumber), name: String }
SheetTeam        = { id: Int, title: NonEmptyString, players: Array(SheetPlayer) }
SheetGoal        = { key: String, team: Side, period: Int, clock: Clock, scorerId: NullOr(Int),
                     assistIds: Array(Int), powerPlay: Boolean, shortHanded: Boolean, emptyNet: Boolean }
SheetPenalty     = { key: String, team: Side, period: Int, clock: Clock, playerId: NullOr(Int),
                     label: String, minutes: Int }
Scoresheet       = { gamesheetGameId: Int, seasonId: Int, fetchedAt: Int, scheduledStart: String,
                     periodMinutes: Array(Int), home: SheetTeam, away: SheetTeam,
                     goals: Array(SheetGoal), penalties: Array(SheetPenalty) }
Placement        = { videoMs: NullOr(Int), precisionMs: NullOr(Int), clipIndex: NullOr(Int),
                     placed: Literals(["anchor", "between", "none"]) }
PlacedScoresheet = { scoresheet: Scoresheet, placements: Record(String, Placement) }   // keyed by event key
SeasonGame       = { gamesheetGameId: Int, scheduledStart: String, home: String, away: String,
                     homeScore: NullOr(Int), awayScore: NullOr(Int), surfaceId: NullOr(String),
                     livebarnUrl: NullOr(String), strixGameId: NullOr(String) }
SeasonGamesPage  = { games: Array(SeasonGame), nextOffset: NullOr(Int), surfaces: Literals(["ok", "unavailable"]) }
NewImport        = { gamesheetGameId: Int, homeJersey: NonEmptyString, awayJersey: NonEmptyString, level: Level }
```

- Produces, in `api.ts`: group `seasons` with `listSeasonGames` `GET /seasons/:seasonId/games` (params `seasonId`, url param `offset` optional, success `SeasonGamesPage`) and `importGame` `POST /imports` (payload `NewImport`, success `Game`, error `NotFound`); group `scoresheet` with `getScoresheet` `GET /games/:id/scoresheet` (success `PlacedScoresheet`, error `NotFound`) and `refreshScoresheet` `POST /games/:id/scoresheet/refresh` (success `PlacedScoresheet`, error `NotFound`). Both groups added to `Api`.

- [ ] **Step 1: Write the failing test (T1)** in `packages/contracts/test/game.test.ts`: `decodes a game stored before the GameSheet link existed`. Take the JSON of a full `Game` with no `gamesheet` key, decode it with the same codec the stores use, and assert `decoded.gamesheet` is `null`; then encode and decode a game with `gamesheet: { gameId: 5001, seasonId: 1001, surfaceId: "771" }` and assert it round-trips.
- [ ] **Step 2: Run** `pnpm vitest run --project contracts` and see it fail on the missing field.
- [ ] **Step 3: Implement** the schemas and endpoints above. Narrow `MODE_OPTIONS` and `ModeField` in the web app to `ManualMode`, and add `gamesheet: null` to literal `Game` values in tests and `gameFrom` in `apps/worker/src/api-router.ts`.
- [ ] **Step 4: Run** the full gate. Expected: pass.
- [ ] **Step 5: Commit** `feat(contracts): scoresheet, season games and scoresheet mode`.

---

### Task 2: Domain: placing scoresheet events on the video

**Files:**
- Create: `packages/domain/src/clock.ts`, `packages/domain/src/anchors.ts`, `packages/domain/src/livebarn.ts`
- Modify: `packages/domain/src/thresholds.ts`, `packages/domain/src/windows.ts`, `packages/domain/src/index.ts`
- Test: `packages/domain/test/anchors.test.ts`

**Interfaces:**
- Produces:

```ts
// clock.ts
export const clockSeconds: (clock: string) => number                                    // "11:55" -> 715
export const elapsedInPeriodSec: (clockSec: number, periodMinutes: number) => number    // 20 min, 715 -> 485
// anchors.ts
export interface SheetMoment { readonly key: string; readonly type: "goal" | "penalty"; readonly team: "home" | "away"; readonly period: number; readonly elapsedSec: number }
export interface Sighting { readonly type: "goal" | "penalty"; readonly team: "home" | "away"; readonly videoMs: number; readonly precisionMs: number; readonly confidence: number }
export interface Placed { readonly key: string; readonly videoMs: number | null; readonly precisionMs: number | null; readonly placed: "anchor" | "between" | "none" }
export const placeSheet: (moments: ReadonlyArray<SheetMoment>, sightings: ReadonlyArray<Sighting>) => ReadonlyArray<Placed>
// windows.ts
export const clipIndexAt: (videoMs: number) => number                                   // Math.floor(videoMs / STEP_MS)
// livebarn.ts
export const livebarnLink: (surfaceId: string, localStart: string) => string | null     // null unless localStart starts YYYY-MM-DDTHH:mm
// thresholds.ts
export type Mode = "auto" | "review" | "scoresheet"                                     // decide(): scoresheet behaves as review
```

- [ ] **Step 1: Write the failing table test (T2)** `places scoresheet events from model sightings`, one row per case, literal expectations:

| Case | Moments (key type team period elapsedSec) | Sightings (type team videoMs precisionMs confidence) | Expected (key → videoMs, precisionMs, placed) |
|---|---|---|---|
| anchored and between | g1 goal home 1 300; g2 goal away 1 600; p1 penalty home 1 900; g3 goal home 2 120 | goal home 400000 30000 90; penalty home 1000000 30000 70; goal home 2500000 10000 85 | g1 → 400000, 30000, anchor; g2 → 700000, 600000, between; p1 → 1000000, 30000, anchor; g3 → 2500000, 10000, anchor |
| a false sighting is ignored | g1 goal home 1 300 | goal away 50000 30000 45; goal home 400000 30000 90 | g1 → 400000, 30000, anchor |
| more matches beat one confident match | g1 goal home 1 300; g2 goal home 1 900 | goal home 400000 30000 50; goal home 1000000 30000 95 | g1 → 400000, 30000, anchor; g2 → 1000000, 30000, anchor |
| an anchor on one side only | g1 goal home 1 300; g2 goal away 1 600 | goal home 400000 30000 90 | g1 → anchor; g2 → null, null, none |
| no bracket across periods | g1 goal home 1 300; g2 goal away 2 60; g3 goal home 2 120 | goal home 400000 30000 90; goal home 2500000 10000 85 | g2 → null, null, none |
| nothing sighted | g1 goal home 1 300 | (none) | g1 → null, null, none |

- [ ] **Step 2: Run** `pnpm vitest run --project domain` and see it fail.
- [ ] **Step 3: Implement.** `placeSheet` sorts moments by period then `elapsedSec` and sightings by `videoMs`, then finds the order-preserving pairing of moments to sightings (a pair needs the same type and team) that maximises the sum of `1000 + confidence`, by dynamic programming over the two lists; a paired moment is `anchor` with the sighting's `videoMs` and `precisionMs`. An unpaired moment with an anchor before and after it in the same period is `between`: `videoMs` is linear in `elapsedSec` between the two anchors, rounded, and `precisionMs` is the distance between the two anchors' `videoMs`. Every other moment is `none`. Results come back in the input order. Add the other functions as signed.
- [ ] **Step 4: Run** the gate. Expected: pass.
- [ ] **Step 5: Commit** `feat(domain): place scoresheet events from anchors`.

---

### Task 3: Data Gateway client

**Files:**
- Create: `apps/worker/src/gamesheet/gateway.ts`, `apps/worker/src/gamesheet/fixture-gateway.ts`
- Create: `apps/worker/fixtures/gateway/season-1001.json`, `apps/worker/fixtures/gateway/game-5001.json`, `apps/worker/test/fixtures/gateway-detail-odd.json`
- Modify: `apps/worker/src/env.ts`, `apps/worker/src/logs.ts` (outage `gateway-unavailable`), `apps/worker/wrangler.jsonc` (var `DATA_GATEWAY_URL`), `docs/runbooks/setup.md`
- Test: `apps/worker/test/gateway.test.ts`

**Interfaces:**
- Consumes: `Scoresheet` (Task 1).
- Produces:

```ts
export interface SeasonGameRow { readonly gamesheetGameId: number; readonly scheduledStart: string; readonly home: string; readonly away: string; readonly homeScore: number | null; readonly awayScore: number | null }
export interface GameDetail { readonly scoresheet: Scoresheet; readonly surfaceId: string | null }
export interface Gateway {
  seasonGames(seasonId: number, offset: number): Promise<{ readonly games: ReadonlyArray<SeasonGameRow>; readonly nextOffset: number | null }>
  gameDetail(gameId: number): Promise<GameDetail | undefined>
}
export const SEASON_PAGE = 50
export const gatewayFor: (env: Env) => Gateway        // fixture gateway when env.FIXTURES === "1"
```

Gateway facts: every request carries `X-Gamesheet-Consumer-Apikey: <DATA_GATEWAY_API_KEY>`. Season games: `GET {DATA_GATEWAY_URL}/completed-games/v4?filter[seasons]=<id>&filter[limit]=50&filter[offset]=<n>`; rows are `data[].game` with `id`, `scheduledStartTime`, `home.title`, `visitor.title`, and each side's score at `scoreboard[0].final`; `nextOffset` is `offset + 50` when 50 rows came back, else `null`. Game detail: `GET {DATA_GATEWAY_URL}/games/<id>/game-detail/v4`; a 404 is `undefined`; any other failure throws. The detail's fields used are `data.game.{id, seasonId, scheduledStartTime, periods, broadcasters}`, `data.teams.{home, visitor}.{id, title}`, `data.lineups.{home, visitor}.{players, goalies}[].{id, number, firstName, lastName}`, `data.boxScore.goals.{home, visitor}[].{period, clockTime, scorer, assist1, assist2, ppg, shg, en}` and `data.boxScore.penalties.{home, visitor}[].{penalized.id, penalty.{period, clockTime, label, length}}`. `visitor` is Strix's `away`. Lineup `number` and penalty `length` and `penalized.id` arrive as strings. A team's `players` is its skaters then its goalies; a number that is not 0 to 99 is `null`; `name` is first and last name joined and trimmed. `periodMinutes` is the `periods` values in period order. Keys are `g1…` and `p1…` in game order (period ascending, clock descending, home first on a tie). `surfaceId` is `broadcasters.livebarn.surfaceId` when present. The new stats widget's `lib/data-gateway.ts` (`fetchSeasonScores`, `fetchGameDetail`, and its `GameSheetUrl` class for default query parameters) is the reference for anything not listed.

The fixture gateway serves season 1001 with two games, 5001 (detail in `game-5001.json`: one away goal in period 1 at 11:55, one home minor in period 1 at 08:00, lineups of three per side) and 5002 (no detail fixture, so `gameDetail(5002)` is `undefined`). The away goal matters: the fixture Clef's `goal.json` answers `goal_team: away`.

- [ ] **Step 1: Write the failing tests (T3)** against `gatewayFor({ ...env, FIXTURES: undefined, DATA_GATEWAY_URL: "https://gateway.example.test", DATA_GATEWAY_API_KEY: "k" })` with `vi.spyOn(globalThis, "fetch")`:
  - `reads a game detail into a scoresheet`: fetch returns `game-5001.json`; assert the request URL is `https://gateway.example.test/games/5001/game-detail/v4`, the api-key header is `k`, and the result's `scoresheet.goals` equals `[{ key: "g1", team: "away", period: 1, clock: "11:55", scorerId: <id>, assistIds: [<id>], powerPlay: false, shortHanded: false, emptyNet: false }]` and `penalties` equals the one home minor with `minutes: 2`, with ids as written in the fixture.
  - `keeps overtime, drops shootout rows and tolerates missing players`: fetch returns `gateway-detail-odd.json` (a goal with `scorer: null`, a penalty with `penalized.id: null`, a goal in `"ot_1"`, a goal in a period `"so"`); assert the null scorer and null player survive as `null`, the overtime goal has `period: 4`, and no goal has the shootout's clock.
  - `answers undefined for a game the gateway does not have`: fetch returns 404; assert `undefined`.
- [ ] **Step 2: Run** `pnpm vitest run --project worker test/gateway.test.ts`; see it fail.
- [ ] **Step 3: Implement** `gateway.ts` with an Effect Schema decoder for exactly the fields listed, and `fixture-gateway.ts`. Add the settings to `Env`, the var to `wrangler.jsonc`, and a "GameSheet access" section to `docs/runbooks/setup.md` naming the var and the four secrets with `wrangler secret put`.
- [ ] **Step 4: Run** the gate. Expected: pass.
- [ ] **Step 5: Commit** `feat(worker): read season games and game detail from the data gateway`.

---

### Task 4: LiveBarn surface ids from Firestore

**Files:**
- Create: `apps/worker/src/gamesheet/surfaces.ts`
- Modify: `apps/worker/src/logs.ts` (outage `surfaces-unavailable`)
- Test: `apps/worker/test/surfaces.test.ts`

**Interfaces:**
- Produces:

```ts
export type Surfaces = { readonly kind: "ok"; readonly ids: ReadonlyMap<number, string> } | { readonly kind: "unavailable" }
export type SurfaceLookup = (gameIds: ReadonlyArray<number>) => Promise<Surfaces>
export const surfacesFor: (env: Env) => SurfaceLookup     // never rejects
```

With `FIXTURES=1` the lookup answers `{ kind: "ok", ids: new Map([[5001, "771"]]) }`. With any Firestore setting unset it answers `unavailable`. Otherwise it signs a service-account JWT with `jose` (RS256; `iss` and `sub` the client email; `aud` `https://oauth2.googleapis.com/token`; `scope` `https://www.googleapis.com/auth/datastore`; one hour), exchanges it at that token URL with grant type `urn:ietf:params:oauth:grant-type:jwt-bearer`, and posts to `https://firestore.googleapis.com/v1/projects/<project>/databases/(default)/documents:batchGet` with document names `…/documents/games/<gameId>` and a field mask of `data.broadcasterSurfaceId`, at most 100 documents per request. A surface id is kept only if it matches `^[1-9]\d*$` after trimming. Confirm the `batchGet` response shape against Google's Firestore REST reference before writing its decoder. Any thrown error or non-2xx answer is logged as `surfaces-unavailable` and becomes `unavailable`.

- [ ] **Step 1: Write the failing tests (T4)** with the three Firestore settings set to test values (a generated RSA key) and `fetch` stubbed by URL:
  - `reads surface ids for the games that have one`: token call answers a token; `batchGet` answers documents for games 5001 (`"771"`), 5002 (missing) and 5003 (`"abc"`); assert `{ kind: "ok" }` with ids exactly `[[5001, "771"]]`.
  - `answers unavailable when Firestore fails`: `batchGet` answers 503; assert `{ kind: "unavailable" }` and that the promise did not reject.
- [ ] **Step 2: Run** the file; see it fail.
- [ ] **Step 3: Implement** `surfaces.ts`.
- [ ] **Step 4: Run** the gate. Expected: pass.
- [ ] **Step 5: Commit** `feat(worker): read livebarn surface ids from firestore`.

---

### Task 5: Season list and import

**Files:**
- Create: `apps/worker/src/gamesheet/import-routes.ts`, `apps/worker/migrations/0002-gamesheet.sql`, `apps/worker/src/game/db/migrations/0002-scoresheets.sql`
- Modify: `apps/worker/src/api-router.ts`, `apps/worker/src/games-index/games-index.ts`, `apps/worker/src/games-index/schema.sql`, `apps/worker/src/game/db/migrations.ts`, `apps/worker/src/game/store.ts`, `apps/worker/src/game/game-do.ts`
- Test: `apps/worker/test/import-routes.test.ts`

**Interfaces:**
- Consumes: `gatewayFor`, `surfacesFor`, `livebarnLink`, `Scoresheet`, `NewImport`, `SeasonGamesPage`.
- Produces:

```ts
// import-routes.ts
export const seasonGames: (request: Request, env: Env, seasonId: number) => Promise<Response>   // SeasonGamesPage
export const importGame: (request: Request, env: Env) => Promise<Response>                       // Game
// games-index.ts
export const gamesByGamesheetIds: (db: D1Database, ids: ReadonlyArray<number>) => Promise<ReadonlyMap<number, Game>>
// store.ts
export const saveScoresheet: (sql: SqlStorage, scoresheet: Scoresheet) => void
export const latestScoresheet: (sql: SqlStorage) => Scoresheet | undefined
// game-do.ts
import(game: Game, scoresheet: Scoresheet): void
```

D1: `games` gains `gamesheet_game_id INTEGER NULL`, written by `insertGame` from `game.gamesheet?.gameId`. `0002-gamesheet.sql` is the `ALTER TABLE`; `schema.sql` (the test schema, applied as one statement) gets the column in its `CREATE TABLE`. DO: `0002-scoresheets.sql` creates `scoresheets (id INTEGER PRIMARY KEY, fetched_at INTEGER NOT NULL, json TEXT NOT NULL) STRICT`.

Routing in `api-router.ts`: `GET /api/seasons/<digits>/games` and `POST /api/imports` are answered by the Worker, before the per-game route. A gateway failure answers 503 through the existing `unavailable` helper with outage `gateway-unavailable`.

`seasonGames` reads one gateway page (`offset` from the query, default 0), looks up surfaces and existing Strix games for that page's ids, and answers `SeasonGamesPage`: `surfaceId` from the lookup or `null`; `livebarnUrl` from `livebarnLink` when there is a surface; `strixGameId` from the index; `surfaces` is the lookup's kind.

`importGame` decodes `NewImport`; if the index already has that GameSheet game it answers that game; else reads the game detail (`undefined` answers `NotFound`), takes the surface from the detail or else from the surface lookup, and creates a game with `mode: "scoresheet"`, `name` `"<away title> at <home title>, <YYYY-MM-DD of scheduledStart>"`, each team's `name` its title, `jersey` from the payload and `roster` its players' non-null numbers without repeats, `timing` the level's preset with `periodMinutes` replaced by the scoresheet's first period length when it has one, default thresholds, and `gamesheet: { gameId, seasonId, surfaceId }`. It calls the DO's `import`, which saves the game and the snapshot, then `insertGame`.

- [ ] **Step 1: Write the failing tests (T5, T6)** through `routeApi` with the `local` environment's fixtures:
  - `lists a season's games with surface, link and in-Strix mark`: after importing 5001, `GET /api/seasons/1001/games` answers `surfaces: "ok"`, `nextOffset: null`, game 5001 with `surfaceId: "771"`, `livebarnUrl: "https://livebarn.com/en/video/771/<date>/<HH:mm>"` (literal, from the fixture's scheduled start) and `strixGameId` equal to the imported game's id, and game 5002 with `surfaceId: null`, `livebarnUrl: null`, `strixGameId: null`.
  - `still lists the season when surfaces are unavailable`: same request with `surfacesFor` mocked to answer `unavailable`; assert both games listed, `surfaces: "unavailable"`, every `surfaceId` `null`.
  - `imports a game in scoresheet mode with its rosters and surface`: `POST /api/imports` `{ gamesheetGameId: 5001, homeJersey: "white", awayJersey: "red", level: "junior-pro" }` answers a game with `mode: "scoresheet"`, the literal name, both rosters' numbers from the fixture, `gamesheet: { gameId: 5001, seasonId: 1001, surfaceId: "771" }`, and `listGames` then has one game.
  - `importing the same game again returns the first one`: second identical POST answers the same `id`; `listGames` still has one game.
  - `answers not found for a game the gateway does not have`: `gamesheetGameId: 5002` answers 404.
- [ ] **Step 2: Run** the file; see it fail.
- [ ] **Step 3: Implement** the routes, the index column and query, the snapshot store and the DO method.
- [ ] **Step 4: Run** the gate. Expected: pass.
- [ ] **Step 5: Commit** `feat(worker): list a season's games and import one`.

---

### Task 6: Scoresheet mode in the game

**Files:**
- Create: `apps/worker/src/game/scoresheet.ts`
- Modify: `apps/worker/src/game/http.ts`, `apps/worker/src/game/store.ts` (`countsOf`), `apps/worker/src/game/game-do.ts`
- Test: `apps/worker/test/game-scoresheet.test.ts`

**Interfaces:**
- Consumes: `placeSheet`, `clockSeconds`, `elapsedInPeriodSec`, `clipIndexAt` (Task 2); `latestScoresheet`, `saveScoresheet`, `mergedEventsOf` (store); `gatewayFor` (Task 3).
- Produces: `placedScoresheetOf: (sql: SqlStorage) => PlacedScoresheet | undefined`; the two `scoresheet` endpoints served by the game's HTTP API; `GameActions.refreshScoresheet(): Promise<PlacedScoresheet>`.

`placedScoresheetOf` reads the newest snapshot; turns its goals and penalties into `SheetMoment`s (elapsed time from the event's clock and its period's length in `periodMinutes`, falling back to the game's `timing.periodMinutes`); takes as sightings the merged machine events of type `goal` and `penalty`; calls `placeSheet`; and adds `clipIndex` (`clipIndexAt(videoMs)`, or `null`). It is computed on every read, so it never depends on the order answers arrived in.

In scoresheet mode: `listEvents` answers `[]`; `countsOf` reports `events` as the snapshot's goals plus penalties, `drafts` 0 and `needs` as the number placed `none`. `getScoresheet` answers `NotFound` for a game with no snapshot. `refreshScoresheet` reads the game detail again, saves it as a new snapshot (a missing game answers `NotFound`), publishes `["events", "game"]` and answers the placed scoresheet.

- [ ] **Step 1: Write the failing tests (T7, T8)**, in the style of `apps/worker/test/game-http.test.ts` and `answer-ready.test.ts` (an imported game 5001, clips recorded with `clipReady`, answers delivered with `answerReady` from the committed fixture answers):
  - `an imported game lists no events and places its scoresheet once clips are classified`: before any answer, `GET …/scoresheet` has placement `g1` `{ placed: "none", videoMs: null, precisionMs: null, clipIndex: null }`; after `goal.json` is delivered for clip 0, `g1` is `{ placed: "anchor", videoMs: 0, precisionMs: 30000, clipIndex: 0 }`, `GET …/events` is `[]`, and the game's `counts.events` is 2.
  - `refresh stores a new snapshot and reads return the newest`: with the gateway mocked to answer a detail with a second away goal, `POST …/scoresheet/refresh` answers a scoresheet with two goals, a later `GET` agrees, and the `scoresheets` table has two rows.
- [ ] **Step 2: Run** the file; see it fail.
- [ ] **Step 3: Implement** `scoresheet.ts`, the handlers and the `countsOf` branch.
- [ ] **Step 4: Run** the gate. Expected: pass.
- [ ] **Step 5: Commit** `feat(worker): scoresheet mode with placed scoresheet events`.

---

### Task 7: The import screen

**Files:**
- Create: `apps/web/src/api/seasons.ts`, `apps/web/src/features/import/import-page.tsx`, `season-form.tsx`, `season-games.tsx`, `season-game-row.tsx`, `import-dialog.tsx` (all in `features/import/`)
- Modify: `apps/web/src/shell/router.tsx` (route `/import`), `apps/web/src/shell/shell.tsx` (nav links `Games`, `Import`), `docs/runbooks/source-video.md`
- Test: `apps/web/test/import-page.test.tsx`

**Interfaces:**
- Consumes: `listSeasonGames`, `importGame` on the typed client; `SeasonGame`, `NewImport`.
- Produces: `useSeasonGames(seasonId: number | null)` (pages by `nextOffset`), `useImportGame()` (caches the game as `useCreateGame` does); `ImportPage`.

The page: a `Season id` field (digits only) and a `Show games` button; then one row per game with its date, `<away> at <home>`, the score, a badge (`Surface` when `surfaceId` is set; `No surface` when it is not and the page's `surfaces` is `ok`; `Surface unknown` when `surfaces` is `unavailable`), `Open on LiveBarn` (new tab) when `livebarnUrl` is set, and either `In Strix` (a link to `/games/<strixGameId>`) or `Import`. `Load more` shows while `nextOffset` is not null. `Import` opens a dialog with `Home jersey`, `Away jersey` and `Level` (the existing `LevelField`), and its submit posts the import and navigates to `/games/<id>`, where the existing source form takes the video URL.

- [ ] **Step 1: Write the failing test (T9)** in the style of `apps/web/test/create-game-form.test.tsx`, API mocked at the client: `lists a season's games and imports one`. Type `1001`, press `Show games`; assert the 5001 row shows `Surface` and an `Open on LiveBarn` link with the literal URL, the 5002 row shows `No surface` and no such link; press `Import` on 5001, fill `white` and `red`, submit; assert the import was posted with `{ gamesheetGameId: 5001, homeJersey: "white", awayJersey: "red", level: "junior-pro" }` and the router is at `/games/<returned id>`. A second case, `says when surfaces could not be checked`: the page answers `surfaces: "unavailable"`; assert both rows show `Surface unknown`.
- [ ] **Step 2: Run** `pnpm vitest run --project web test/import-page.test.tsx`; see it fail.
- [ ] **Step 3: Implement** the hooks, the components and the route. Add a "From LiveBarn" section to `docs/runbooks/source-video.md`: open the game from the import list's `Open on LiveBarn` link, download each recording covering the game, join them (`ffmpeg -f concat -safe 0 -i list.txt -c copy game.mp4`), then the existing upload and URL steps.
- [ ] **Step 4: Run** the gate. Expected: pass.
- [ ] **Step 5: Commit** `feat(web): import a game from a season's list`.

---

### Task 8: The scoresheet panel on the game page

**Files:**
- Create: `apps/web/src/features/game/scoresheet-panel.tsx`, `apps/web/src/features/game/scoresheet-row.tsx`, `apps/web/src/features/game/scoresheet-format.ts`
- Modify: `apps/web/src/api/games.ts` (`gamesKeys.scoresheet`, `useScoresheet`, `useRefreshScoresheet`), `apps/web/src/api/live.ts`, `apps/web/src/features/game/game-body.tsx`, `apps/web/test/fixtures.ts`
- Test: `apps/web/test/game-body.test.tsx`

**Interfaces:**
- Consumes: `getScoresheet`, `refreshScoresheet`; `PlacedScoresheet`; the game page's existing clip selection.
- Produces: `ScoresheetPanel({ gameId, onSelectClip })`.

For a game in `scoresheet` mode, `GameBody` shows `ScoresheetPanel` where it shows the event list for other modes. The panel lists goals and penalties together in game order. A row reads `P<period> <clock>` (`OT` for period 4 and later), `Goal` or `Penalty`, the team name, and the player as `#<number> <name>` looked up by id in that team's players (`Unknown player` when the id is null or absent); a goal adds its assists the same way, and `PP`, `SH`, `EN` tags; a penalty adds its label and `<minutes> min`. The placement reads `±<n>s` for `anchor`, `approx. ±<n>s` for `between` (`n` is `precisionMs / 1000` rounded) and `Not placed` for `none`. A placed row is a button that selects `clipIndex`; an unplaced row is not a button. A `Refresh scoresheet` button calls refresh. A socket message carrying `events` also invalidates the scoresheet query.

- [ ] **Step 1: Write the failing test (T10)** beside the existing `game-body` cases: `an imported game lists its scoresheet and jumps to a placed event`. Render a scoresheet-mode game whose placed scoresheet has `g1` (away goal, period 1, 11:55, scorer `#9 Sam Reyes`, `anchor`, `precisionMs: 30000`, `clipIndex: 4`) and `p1` (home penalty, `none`). Assert a button containing `P1 11:55`, `Goal`, `#9 Sam Reyes` and `±30s`; assert `Not placed` appears in a row that is not a button; assert no region named `Events`; click the goal and assert the player's video `src` ends `/clips/4/view.mp4`.
- [ ] **Step 2: Run** the file; see it fail.
- [ ] **Step 3: Implement** the hooks, formatters, the two components and the branch in `GameBody`.
- [ ] **Step 4: Run** the gate, then `pnpm dev` and walk it once by hand: `/import`, season `1001`, import 5001, paste `https://example.com/game.mp4`, Start with no overlay, and see the away goal placed and playable.
- [ ] **Step 5: Commit** `feat(web): scoresheet panel with jump to clip`.

---

## After this plan

Deploying needs, once: the D1 migration (`0002-gamesheet.sql` runs in the deploy job), `DATA_GATEWAY_URL` set to the real gateway, and the four secrets from `docs/runbooks/setup.md`. The next plan (dictionary, spotting, moments) is written against the spike results.
