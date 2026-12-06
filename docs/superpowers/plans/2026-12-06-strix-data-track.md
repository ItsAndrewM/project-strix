# Strix data track: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An imported game takes its LiveBarn recordings as downloaded, reads the data inside them, says if the video is a different game, and places every scoresheet goal and penalty on the video from the moment it was entered.

**Architecture:** A game's source becomes an ordered list of recordings. The slicer treats the list as one timeline for slicing and gains a `data` job that reads one recording's data stream and reports the recording's wall-clock start, the GameSheet game id inside it, and the moment each goal and penalty first appears. The game's Durable Object stores those and places scoresheet events from them, keeping model anchors for anything left over.

**Tech Stack:** As before: TypeScript, Effect 4, Workers, Durable Objects (SQLite), Containers with ffmpeg, React 19, vitest 4.

**Spec:** `docs/superpowers/specs/2026-12-06-strix-game-questions-design.md`, build-order step 3, with one cut: this plan places events from **entry times** only (`within 1 min`). Tightening to seconds from the scoreboard snapshots is a follow-up plan, because nothing has yet shown how the board's clock is read. Spike numbers are in `docs/superpowers/specs/2026-12-06-spike-results.md`.

## Global Constraints

- "Tests pass" means `pnpm lint && pnpm typecheck && pnpm test && pnpm build` all exit 0. Node 24.21: `export PATH="$HOME/.nvm/versions/node/v24.21.0/bin:$PATH"`.
- Branch `feature/data-track` from `main`. Commit after every task with a conventional message.
- CI holds `packages/domain` at 100% coverage (`pnpm coverage`). New domain code is fully exercised by its table test.
- Before writing, changing or deleting any test, load the `test-admission` skill; the table below is its plan. Before writing React code, load `react-code-standards` and `react-use-effect-guard`.
- No comments in code except a top-of-file JSDoc block where a file needs explanation, and `// SAFETY:` lines the lint rule requires.
- `@strix/domain` imports nothing from the workspace and no framework. `@strix/contracts` imports `@strix/domain` and `effect` only. `apps/slicer` and `apps/worker` do not import each other: the wire protocol is declared in both, by copy. `Schema.Number` is banned.
- Fixtures contain invented teams, names and ids only. No file, name or id from a real game is committed, including bytes cut from a real recording.
- Recordings are never joined. Joining with ffmpeg drops the data stream (verified: MP4, MOV and Matroska refuse it).
- In a downloaded recording the data stream is the first `data` stream, codec tag `amf0`. Each packet is an AMF0 string (the handler name) followed by an AMF0 object ending `00 00 09`. Handlers seen: `score`, `scoreboard`, `onTimeCoordInfo`, `onSDES`. The object's `payload` key holds a string (type `02` with a 16-bit length, or `0C` with a 32-bit length) of JSON.
- A `score` payload is `{ "timestamp": <epoch ms>, "gamesheet"?: { "data": { "game": { "scheduled_game_id": "<digits>", "home": { "goals": { "<id>": { "scorer": { "id": "<digits>" }, "time": "PP:MM:SS" } }, "penalties": { "<id>": { "offender": { "id": "<digits>" }, "time": "PP:MM:SS" } } }, "visitor": { … } } } } }`. `visitor` is Strix's `away`. `PP` is the period (`01` to `03`; `04` and up are overtime), `MM:SS` the clock.
- An event is **entered** at the video time of the first `score` packet that contains its id. Events already present in a recording's first packet that has a `gamesheet` were entered before that recording and get no entry from it. The payload's own `realTime` is not used: it is local time labelled as UTC.
- An event placed from its entry gets `videoMs = max(0, entry − 25000)`, `precisionMs = 60000`, `placed: "entry"`. The spec's "45 s before" assumed a clip that can start anywhere; clips start every 25 s and run 30 s, and the spike's median entry is about 20 s after the goal.
- Entries win over anchors. An event with no entry keeps what `placeSheet` gives it.
- Copy, exact: placement text `within 1 min` for `entry`; the mismatch notice `This video is GameSheet game {n}, not this game.`; source field label `Video URLs`, help text `One per line, in order.`

## Test plan (test-admission)

| # | Use case | Triggered by | Level | Break it catches | Evidence |
|---|---|---|---|---|---|
| T1 | Scoresheet events take their video time from the matching entry, and fall back to anchors without one | `GET /games/:id/scoresheet` | Unit, table (`placeFromEntries`) | wrong event paired, entry ignored, anchor lost | main path; spec names both sources |
| T2 | A recording's data stream becomes its wall-clock start, the game id inside it, and one entry per goal and penalty first seen in it | the `data` job | Unit, table (`readDataTrack` on packet bytes) | events entered earlier reported again, wrong period or side, a bad packet stopping the read | main path; bytes from a video file (trust boundary); spec's entry rule |
| T3 | A game given two recordings is probed as one timeline with both lengths kept | `POST /games/:id/source` with two URLs | Integration (ingest, fake slicer) | second recording dropped, wrong total duration | main path |
| T4 | Once a recording's data arrives, the scoresheet read places events `entry`; a video of another game is reported on the game | game page of an imported game | Integration (the game's HTTP API) | entries not stored or not offset by earlier recordings, mismatch unseen | main path; spec ("the video checks itself") |
| T5 | The source form sends every URL in order | game page, source form | Integration (rendered form) | URLs lost or reordered | main path |
| T6 | An imported game's page says `within 1 min` on an entry-placed row and shows the mismatch notice | game page | Integration (rendered `GameBody`) | wrong precision text, silent mismatch | main path; spec |

Left untested: real ffmpeg reading two real files as one timeline and a real recording's data stream (checked by hand in Tasks 2 and 3, with the commands given); the fixture slicer; docs.

## Review Focus

1. A recording with no data stream, or with `score` packets and no `gamesheet` yet (warm-up): the job reports no game id and no entries, and the game still slices. T2, Task 3.
2. A recording that starts mid-game: events already entered must not be reported as entered at its first second. T2, Task 3.
3. Two events with the same team, period and clock (coincident penalties): each takes its own entry, matched by player. T1, Task 1.
4. The second recording's entries must be offset by the first recording's length. T4, Task 4.
5. A game stored before this change has `source: { kind: "url" }` and no `videoGameId`; it must still load. Task 1 (extends the existing decode test).

---

### Task 1: Contracts and domain

**Files:**
- Modify: `packages/contracts/src/game.ts`, `packages/contracts/src/scoresheet.ts`, `packages/contracts/src/api.ts`, `packages/contracts/src/index.ts`
- Create: `packages/domain/src/entries.ts`; modify `packages/domain/src/index.ts`
- Test: `packages/domain/test/entries.test.ts`, `packages/contracts/test/game.test.ts`

**Interfaces:**
- Produces, contracts: `Source` gains `{ kind: "urls", urls: NonEmptyArray(String) }` (the `url` member stays for stored games); `Game.videoGameId: Int | null`, `null` when the key is absent; `Placement.placed` gains `"entry"`; `setSource` payload becomes `{ urls: NonEmptyArray(String) }`.
- Produces, domain:

```ts
export interface Entry { readonly type: "goal" | "penalty"; readonly team: "home" | "away"; readonly period: number; readonly clock: string; readonly playerId: number | null; readonly videoMs: number }
export interface SheetEvent { readonly key: string; readonly type: "goal" | "penalty"; readonly team: "home" | "away"; readonly period: number; readonly clock: string; readonly playerId: number | null }
export const ENTRY_LEAD_MS = 25_000
export const ENTRY_PRECISION_MS = 60_000
export const placeFromEntries: (events: ReadonlyArray<SheetEvent>, entries: ReadonlyArray<Entry>) => ReadonlyMap<string, { readonly videoMs: number; readonly precisionMs: number }>
```

An event pairs with an unused entry of the same type, team, period and clock. When both carry a player id they must be equal; an entry with a null player id pairs with any. Each entry is used once, earliest first.

- [ ] **Step 1: Write the failing table test (T1)** `places scoresheet events from their entries`:

| Case | Events (key type team period clock playerId) | Entries (type team period clock playerId videoMs) | Expected map |
|---|---|---|---|
| matched | g1 goal away 1 13:57 7009 | goal away 1 13:57 7009 711000 | g1 → 686000, 60000 |
| near the start | g1 goal away 1 19:50 7009 | goal away 1 19:50 7009 10000 | g1 → 0, 60000 |
| no entry | g1 goal away 1 13:57 7009 | (none) | (empty) |
| other player | g1 goal away 1 13:57 7009 | goal away 1 13:57 7014 711000 | (empty) |
| same clock, two players | p1 penalty home 2 08:00 6004; p2 penalty home 2 08:00 6010 | penalty home 2 08:00 6010 900000; penalty home 2 08:00 6004 905000 | p1 → 880000; p2 → 875000 |
| entry without a player | g1 goal home 3 00:02 null | goal home 3 00:02 6016 765000 | g1 → 740000, 60000 |

- [ ] **Step 2: Run** `pnpm vitest run --project domain`; see it fail.
- [ ] **Step 3: Implement** `entries.ts` and the contract changes. Extend the existing "stored before" decode test in `game.test.ts`: a stored game with `source: { kind: "url", url }` and no `videoGameId` decodes with `videoGameId: null`. Add `videoGameId: null` to literal `Game` values across tests and `gameFrom`.
- [ ] **Step 4: Run** the gate. Expected: pass (the worker and web still send and read one URL; Task 2 changes them, so in this task wrap the single URL as `{ urls: [url] }` at the two call sites the compiler reports).
- [ ] **Step 5: Commit** `feat: sources as a list, entry placement in the domain`.

---

### Task 2: A game takes several recordings

**Files:**
- Modify: `apps/slicer/src/protocol.ts`, `apps/slicer/src/ffmpeg.ts`, `apps/slicer/src/jobs.ts`, `apps/slicer/fixtures/slice-request.json`
- Modify: `apps/worker/src/slicer/protocol.ts`, `apps/worker/src/slicer/fixture-slicer.ts`, `apps/worker/src/game/ingest.ts`, `apps/worker/src/game/ranges.ts`, `apps/worker/src/game/http.ts`, `apps/worker/src/game/store.ts`, `apps/worker/src/game/db/migrations.ts`
- Create: `apps/worker/src/game/db/migrations/0003-recordings.sql`
- Modify: `apps/web/src/api/games.ts`, `apps/web/src/features/game/source-form.tsx`, `apps/web/src/features/games/` (the create form's URL field), `e2e/create-and-classify.spec.ts`, `docs/runbooks/source-video.md`
- Test: `apps/worker/test/ingest.test.ts`, `apps/web/test/` (the source form's test file, or a new `source-form.test.tsx`)

**Interfaces:**
- Produces, protocol (both copies): `ProbeRequest { sources: string[]; frameAtMs }`, `ProbeResult` gains `recordings: Array<{ durationMs: number }>` (its `durationMs` is their sum), `SliceRequest { sources: string[]; crop; windows }`.
- Produces, store: table `recordings (idx INTEGER PRIMARY KEY, duration_ms INTEGER NOT NULL, wall_at_zero_ms INTEGER NULL, game_id_in_video INTEGER NULL, data TEXT NOT NULL)` with `data` one of `pending`, `done`, `none`, `failed`; `saveRecordings(sql, durations: ReadonlyArray<number>)` (replaces all rows, `data` `pending`), `readRecordings(sql)`, and `forgetClips` also clears `recordings`.
- Produces, ingest: `setSource(deps, urls: ReadonlyArray<string>)`.

The slicer probes each source for its duration. For one source it behaves as today. For several it writes an ffconcat list to a temp file (`ffconcat version 1.0`, then `file '<url>'` and `duration <seconds>` per source) and reads it with `-f concat -safe 0 -protocol_whitelist file,http,https,tcp,tls`, so slicing sees one timeline of video and audio.

The runbook's "From LiveBarn" section changes: download each half-hour recording, upload each one, mint a URL for each, paste them one per line in order. The join step is removed, with the reason.

- [ ] **Step 1: Write the failing tests.** T3 in `ingest.test.ts`, in that file's style with its fake slicer: `a source of two recordings is probed as one timeline`: set a source of two URLs with the fake answering `recordings: [{ durationMs: 1800000 }, { durationMs: 1750000 }]`; assert the slicer was asked with both URLs in order, the game's `durationMs` is `3550000`, its source is `{ kind: "urls", urls: [both] }`, and `readRecordings` has two rows with those lengths and `data: "pending"`. T5 in the web test: `sends every video URL in order`: type two URLs on two lines into `Video URLs`, submit, assert the request body is `{ urls: [first, second] }`; a blank line between them is ignored.
- [ ] **Step 2: Run** both files; see them fail.
- [ ] **Step 3: Implement.** Update the committed slicer fixture and the worker's protocol test to the new shapes. Update the e2e spec's field label to `Video URLs`.
- [ ] **Step 4: Check by hand** with local ffmpeg: `ffmpeg -f lavfi -i testsrc=d=40:r=30 -f lavfi -i sine=d=40 -shortest a.mp4` (and `b.mp4`), serve the folder with `python3 -m http.server`, run the slicer (`pnpm --filter @strix/slicer start` or its documented dev command) and post a probe and a slice with both URLs and one window at `startMs: 25000`. Expect a total of 80,000 ms and a 30-second clip that crosses the join. Put the commands and output in the report.
- [ ] **Step 5: Run** the gate and `pnpm e2e`. Expected: pass.
- [ ] **Step 6: Commit** `feat: a game's video is a list of recordings`.

---

### Task 3: The slicer reads a recording's data track

**Files:**
- Create: `apps/slicer/src/amf.ts`, `apps/slicer/src/data-track.ts`
- Modify: `apps/slicer/src/protocol.ts`, `apps/slicer/src/jobs.ts`, `apps/slicer/src/server.ts`, `apps/worker/src/slicer/protocol.ts`
- Test: `apps/slicer/test/data-track.test.ts`

**Interfaces:**
- Produces, protocol (both copies):

```ts
export interface DataRequest { source: string }
export type DataProgress =
  | { kind: "recording"; wallAtZeroMs: number | null; gameIdInVideo: number | null }
  | { kind: "entry"; ptsMs: number; type: "goal" | "penalty"; side: "home" | "away"; period: number; clock: string; playerId: number | null }
  | { kind: "done" }
```

- Produces, slicer: route `POST /data` streaming `DataProgress` as NDJSON, like `/slice`; `amf.ts` `payloadOf(packet: Uint8Array): { handler: string; payload: string | null }`; `data-track.ts` `readDataTrack(packets: ReadonlyArray<{ ptsMs: number; bytes: Uint8Array }>): ReadonlyArray<DataProgress>` (pure; ends with `done`).

The job gets packet times and sizes with `ffprobe -v error -select_streams d:0 -show_entries packet=pts_time,size -of csv=p=0 <source>`, the bytes with `ffmpeg -v error -i <source> -map 0:d:0 -c copy -f data -`, and cuts the bytes by the sizes. A source with no data stream reports `recording` with two nulls, then `done`. `wallAtZeroMs` is the median of `timestamp − ptsMs` over `score` packets. `gameIdInVideo` is the last `scheduled_game_id` seen. A packet that is not a `score`, or whose payload is not that JSON, is skipped.

- [ ] **Step 1: Write the failing table test (T2)** `reads a recording's data track`. A test helper builds packets from a handler name and a JS object (AMF0 as in Global Constraints, 16-bit payload length). Cases, each a list of packets and the expected progress:
  - `entries are the first sight of each event`: `score` packets at 1000, 3500 and 6000 ms with timestamps `1700000001000`, `1700000003500`, `1700000006000`; the first has a `gamesheet` with game id `"5001"` and no events; the second adds away goal `a1` (`time` `"01:19:50"`, scorer id `"7009"`); the third adds home penalty `b1` (`time` `"01:19:20"`, offender id `"6004"`). Expect `recording` `{ wallAtZeroMs: 1700000000000, gameIdInVideo: 5001 }`, an entry at `3500` (`goal`, `away`, period 1, clock `19:50`, player `7009`), an entry at `6000` (`penalty`, `home`, period 1, clock `19:20`, player `6004`), `done`.
  - `events entered before the recording are not reported`: the first `gamesheet` packet already holds `a1`; a later one adds `a2`. Expect one entry, for `a2`.
  - `warm-up has a clock and no game`: `score` packets with only `timestamp`. Expect `recording` with the wall time and `gameIdInVideo: null`, no entries.
  - `other handlers and broken payloads are skipped`: a `scoreboard` packet, an `onSDES` packet with no payload, and a `score` packet whose payload is `"{"`, around one good packet. Expect the same as the good packet alone.
  - `overtime`: a goal with `time` `"04:03:10"`. Expect period 4, clock `03:10`.
  - `nothing`: no packets. Expect `recording` with two nulls, `done`.
- [ ] **Step 2: Run** `pnpm vitest run --project slicer`; see it fail (add the slicer's test project to the root vitest config in its neighbours' style if it has none).
- [ ] **Step 3: Implement** `amf.ts`, `data-track.ts`, the job and the route.
- [ ] **Step 4: Check by hand** against the real recording in `~/Downloads` (`The_Rinks_at_Summit_Centre_East_Rink_2026-12-05T192954.mp4`, the 19:30 slot of game 3073879): run the job on its path and expect `gameIdInVideo: 3073879`, a wall start of about `2026-12-06T02:29:55Z`, and five entries (periods 3: 12:27, 06:37, 06:15, 00:02, 00:00). Put the output, without player ids, in the report. Nothing from the file is committed.
- [ ] **Step 5: Run** the gate. Expected: pass.
- [ ] **Step 6: Commit** `feat(slicer): read the data track of a recording`.

---

### Task 4: The game stores and uses the data

**Files:**
- Create: `apps/worker/src/game/recordings.ts`
- Modify: `apps/worker/src/slicer/slicer.ts`, `apps/worker/src/slicer/slicer-container.ts`, `apps/worker/src/slicer/fixture-slicer.ts`, `apps/worker/src/game/ingest.ts`, `apps/worker/src/game/game-do.ts`, `apps/worker/src/game/store.ts`, `apps/worker/src/game/scoresheet.ts`, `apps/worker/src/game/db/migrations/0003-recordings.sql`
- Test: `apps/worker/test/game-scoresheet.test.ts`

**Interfaces:**
- Consumes: `DataProgress`, `placeFromEntries`, `saveRecordings`, `readRecordings`.
- Produces: `Slicer.data(req: DataRequest, onProgress: (p: DataProgress) => Promise<void>): Promise<void>`; table `entries (id INTEGER PRIMARY KEY, recording_idx INTEGER NOT NULL, video_ms INTEGER NOT NULL, type TEXT NOT NULL, side TEXT NOT NULL, period INTEGER NOT NULL, clock TEXT NOT NULL, player_id INTEGER NULL)`; `recordings.ts` `runData(deps): Promise<void>` and `recordData(sql, idx: number, progress: ReadonlyArray<DataProgress>): void`.

`start` begins `runData` beside the ranges. It reads the recordings one at a time on slicer slot 0, retries a failed one once, and marks each row `done`, `none` (no data stream) or `failed`. `recordData` replaces that recording's entries, with `video_ms` the entry's `ptsMs` plus the lengths of the recordings before it, and sets the game's `videoGameId` to the first non-null `gameIdInVideo`. After each recording it publishes `["events", "game"]`.

`placedScoresheetOf` builds `SheetEvent`s from the snapshot (a goal's player is its scorer), calls `placeFromEntries` with the stored entries, and gives those events `placed: "entry"`; every other event keeps its `placeSheet` result.

The fixture slicer's `data` answers one recording starting at wall time `1796520594000` with game id `5001`, an away goal entry at `40000` (period 1, `19:50`, player `7009`) and a home penalty entry at `70000` (period 1, `19:20`, player `6004`).

- [ ] **Step 1: Write the failing tests (T4)** beside the existing scoresheet cases:
  - `an imported game places its scoresheet from the video's entries`: import game 5001, save two recordings of `60000` and `60000` ms, call `recordData` for recording 1 (the second) with a `recording` line for game `5001` and a goal entry at `ptsMs: 30000` matching `g1`. Assert `GET …/scoresheet` gives `g1` `{ placed: "entry", videoMs: 65000, precisionMs: 60000, clipIndex: 2 }`, `p1` still `none`, and the game's `videoGameId` is `5001`.
  - `a video of another game is reported`: `recordData` with `gameIdInVideo: 9999`; assert the game's `videoGameId` is `9999`.
- [ ] **Step 2: Run** the file; see it fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the gate. Expected: pass.
- [ ] **Step 5: Commit** `feat(worker): place scoresheet events from the video's entries`.

---

### Task 5: The game page shows it

**Files:**
- Modify: `apps/web/src/features/game/scoresheet-format.ts`, `apps/web/src/features/game/scoresheet-panel.tsx`, `apps/web/src/features/game/game-notice.tsx` (or where game notices are shown), `apps/web/test/fixtures.ts`
- Test: `apps/web/test/game-body.test.tsx`

**Interfaces:**
- Consumes: `Placement.placed` `"entry"`, `Game.videoGameId`, `Game.gamesheet`.

A row placed `entry` reads `within 1 min` and is a button like any placed row. When the game has a GameSheet link, `videoGameId` is not null and differs from `gamesheet.gameId`, the page shows `This video is GameSheet game {n}, not this game.` in a `role="alert"` element above the panel.

- [ ] **Step 1: Write the failing test (T6)** beside the scoresheet cases: `an entry-placed event says within 1 min, and a wrong video is called out`. Render a scoresheet-mode game with `gamesheet.gameId: 5001`, `videoGameId: 9999`, and `g1` placed `entry` with `clipIndex: 2`. Assert a button containing `within 1 min`, an alert reading `This video is GameSheet game 9999, not this game.`, and that clicking the goal plays `/clips/2/view.mp4`. With `videoGameId: 5001` there is no alert.
- [ ] **Step 2: Run** `pnpm vitest run --project web-dom apps/web/test/game-body.test.tsx`; see it fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the gate, then `pnpm dev` and walk it once through the API: import 5001, set a source, start, and read the scoresheet: both events `entry`, the goal at `videoMs: 15000` and the penalty at `45000`.
- [ ] **Step 5: Commit** `feat(web): entry-placed rows and the wrong-video notice`.

---

## After this plan

Deploying runs the Durable Object migration on first use and needs a slicer image rebuild. On the real game from the spike, upload the three recordings, paste their URLs, and all 24 goals and the penalty should read `within 1 min`. The follow-up plan tightens that to seconds from the scoreboard snapshots, starting with a check that the board's clock can be read at all.
