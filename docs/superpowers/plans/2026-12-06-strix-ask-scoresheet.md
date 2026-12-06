# Strix ask page for scoresheet questions: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A signed-in user types a question about goals, assists, points, penalties or who was on the ice, across the games imported into Strix, and gets a count with one playable clip per row.

**Architecture:** Every imported game's scoresheet events and players are mirrored into two D1 tables whenever the game publishes a change, so a question across games is one query. A planner turns the question's words into a small typed plan by asking Clef one pick-one question per part of the plan; the plan is shown as editable chips. A pure domain function turns a plan and the mirrored rows into the answer. Nothing in the answer is written by a model.

**Tech Stack:** As before: TypeScript, Effect 4, Workers, Durable Objects, D1, Workers AI (Clef-omni, text only), React 19, TanStack Router and Query, vitest 4.

**Spec:** `docs/superpowers/specs/2026-12-06-strix-game-questions-design.md`, build-order step 4 ("Asking a question", scoresheet questions only). Play questions, the dictionary and moments are later plans. This plan can be built before or after `2026-12-06-strix-data-track.md`; rows simply show whatever placement a game has.

## Global Constraints

- "Tests pass" means `pnpm lint && pnpm typecheck && pnpm test && pnpm build` all exit 0. Node 24.21: `export PATH="$HOME/.nvm/versions/node/v24.21.0/bin:$PATH"`.
- Branch `feature/ask-scoresheet` from `main`. Commit after every task with a conventional message.
- CI holds `packages/domain` at 100% coverage (`pnpm coverage`). New domain code is fully exercised by its table test.
- Before writing, changing or deleting any test, load the `test-admission` skill; the table below is its plan. Before writing React code, load `react-code-standards` and `react-use-effect-guard`.
- No comments in code except a top-of-file JSDoc block where a file needs explanation, and `// SAFETY:` lines the lint rule requires.
- `@strix/domain` imports nothing from the workspace and no framework. `@strix/contracts` imports `@strix/domain` and `effect` only. `Schema.Number` is banned.
- Fixtures contain invented teams, names and ids only.
- **The model never writes a number or a row.** The planner returns only a `Plan`. Counting, filtering and all wording are code.
- **A player in a plan is a jersey number and, optionally, a team title**, both taken from the lineups of games in Strix. A number worn on two teams with no team chosen answers for both and says so.
- **Games in scope are games imported into Strix** (mode `scoresheet`). "Last N" is the N most recent by scheduled start among games where the plan's team or player appears; games with no scheduled start sort last.
- Events: `goals` (the player scored), `assists`, `points` (goals and assists), `penalties` (the player was penalised), `on_ice_for` (a goal by the player's team with him on the ice), `on_ice_against` (a goal against, with him on the ice). With no player, `goals` and `penalties` are the team's; `assists`, `points`, `on_ice_for` and `on_ice_against` need a player.
- A row's clip: the game's clip at `clipIndex`, started `max(0, videoMs − 12000 − clipStartMs)` into it. A row with no placement has no play button and reads `Not placed`.
- Copy, exact: page title `Ask`; field label `Question`; button `Ask`; chip labels `Event`, `Player`, `Team`, `Games`, `Period`, `Strength`, `Infraction`; the count line `{n} goals` (and `assists`, `points`, `penalties`, `goals for while on the ice`, `goals against while on the ice`; singular for 1); scope line `{n} games in Strix`; notes `{game name}: no video yet`, `{game name}: still processing`, `#{n} is worn on {k} teams. Pick a team.`, `Pick a player for this question.`; a chip the planner was unsure of is marked `Check this`.
- Planner confidence below 0.5 on a chip marks it unsure. It never blocks the answer.

## Test plan (test-admission)

| # | Use case | Triggered by | Level | Break it catches | Evidence |
|---|---|---|---|---|---|
| T1 | A plan and the mirrored events give the right rows, count, scope and notes | `POST /api/answers` | Unit, table (`answerPlan`) | wrong filter, wrong "last N", points double-counted, on-ice sides swapped | main path; spec lists each event kind; non-obvious rules |
| T2 | A game's detail from the gateway carries each goal's on-ice lists and each player's position into the snapshot | import, refresh | Integration (`gatewayFor(env).gameDetail`, `fetch` stubbed), extending the existing gateway test | on-ice lists dropped or attached to the wrong side | API response data (trust boundary); spec |
| T3 | Importing, refreshing or re-placing a game rewrites its rows in the two D1 tables | any publish of a scoresheet game | Integration (the game's Durable Object and D1) | stale or duplicated rows after refresh, placement not reaching the index | main path |
| T4 | A question's words become a plan, with unsure chips marked | `POST /api/questions` | Integration (`routeApi`, planner given recorded Clef answers) | wrong option read from an answer, unsure not flagged, a number not in any lineup accepted | main path; model output (trust boundary) |
| T5 | Asking shows chips, a count and rows; changing a chip re-answers without the model; a row plays its clip at the right second | `/ask` | Integration (rendered page, API mocked at `fetch`) | chips not editable, count from the wrong field, wrong seek | main path |
| T6 | Questions asked are listed newest first and can be asked again | `/ask`, recent list | Integration (`routeApi`) | question not stored, wrong order | main path |

Left untested: how well Clef reads real questions (judged by Andrew on real games, against the success bar in the spec); the fixture planner; the whole flow in a real browser.

## Review Focus

1. A goal with a null scorer, or an on-ice list naming a player id not in the lineup: the row still shows, as `Unknown player`, and is never matched to a number. T1, Task 3.
2. The same jersey number on both teams in one game, or on two teams across games, with no team in the plan: both are answered and the note is shown. T1, Task 3.
3. A game refreshed after its scoresheet changed: its old rows are gone from D1, not added to. T3, Task 2.
4. Clef picks a number or team that is not among the options offered (or the call fails): the chip is left empty and marked unsure; the request still answers. T4, Task 4.
5. A game stored before this change has snapshots with no on-ice lists or positions: they decode as empty lists and `null`. T2, Task 1.

---

### Task 1: The snapshot carries on-ice lists and positions

**Files:**
- Modify: `packages/contracts/src/scoresheet.ts`, `apps/worker/src/gamesheet/gateway.ts`, `apps/worker/fixtures/gateway/game-5001.json`, `apps/worker/test/fixtures/gateway-detail-odd.json`
- Test: `apps/worker/test/gateway.test.ts`

**Interfaces:**
- Produces: `SheetGoal.onIceFor: Array(Int)` and `SheetGoal.onIceAgainst: Array(Int)` (player ids; both decode to `[]` when absent); `SheetPlayer.position: NullOr(String)` (decodes to `null` when absent).

In the gateway's game detail a goal carries `plus` and `minus`: the scoring team's players on the ice and the other team's. Each element is a player id or an object with an `id`; the reference repo's raw schema for game detail (`app-stats-widget-next`, the fixture named `…plus-minus-id-only`) shows both forms. `onIceFor` is the goal's `plus` ids, `onIceAgainst` its `minus` ids. `position` is the lineup player's `position`; goalies get `"goalie"`.

Fixture `game-5001.json` gains, on its one away goal, `plus` of the three away players' ids and `minus` of two home ids, and a position on every player.

- [ ] **Step 1: Extend the failing test (T2).** In `reads a game detail into a scoresheet`, assert `goals[0].onIceFor` and `onIceAgainst` equal the fixture's ids and the first home player's `position` is its literal. In the odd-fixture test, give one goal `plus` as objects with `id` and no `minus`; assert the ids are read and `onIceAgainst` is `[]`. Add to the contracts decode test: a stored snapshot without the new keys decodes with `[]`, `[]` and `null`.
- [ ] **Step 2: Run** `pnpm vitest run --project worker apps/worker/test/gateway.test.ts`; see it fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the gate. Expected: pass.
- [ ] **Step 5: Commit** `feat: on-ice lists and positions in the scoresheet snapshot`.

---

### Task 2: Scoresheet events mirrored in D1

**Files:**
- Create: `apps/worker/migrations/0003-sheet-index.sql`, `apps/worker/src/games-index/sheet-index.ts`
- Modify: `apps/worker/src/games-index/schema.sql` (the test schema; if it must stay one statement, give `applySchema` in `apps/worker/test/games.ts` the new statements one at a time), `apps/worker/src/game/publish.ts`, `apps/worker/src/game/game-do.ts`
- Test: `apps/worker/test/sheet-index.test.ts`

**Interfaces:**
- Consumes: `placedScoresheetOf` (existing).
- Produces:

```ts
export interface IndexedEvent {
  readonly gameId: string; readonly kind: "goal" | "penalty"; readonly key: string
  readonly team: "home" | "away"; readonly period: number; readonly clock: string
  readonly playerId: number | null; readonly assistIds: ReadonlyArray<number>
  readonly onIceFor: ReadonlyArray<number>; readonly onIceAgainst: ReadonlyArray<number>
  readonly powerPlay: boolean; readonly shortHanded: boolean; readonly emptyNet: boolean
  readonly label: string | null; readonly minutes: number | null
  readonly videoMs: number | null; readonly precisionMs: number | null; readonly clipIndex: number | null; readonly placed: string
}
export interface IndexedPlayer { readonly gameId: string; readonly team: "home" | "away"; readonly teamTitle: string; readonly playerId: number; readonly number: number | null; readonly name: string }
export const replaceSheet: (db: D1Database, gameId: string, events: ReadonlyArray<IndexedEvent>, players: ReadonlyArray<IndexedPlayer>) => Promise<void>
export const readSheets: (db: D1Database) => Promise<{ readonly events: ReadonlyArray<IndexedEvent>; readonly players: ReadonlyArray<IndexedPlayer> }>
```

Tables `sheet_events` and `sheet_players`, one row per event and per lineup player, keyed by `game_id` plus `key` or `player_id`; list fields are JSON text. `replaceSheet` deletes the game's rows and inserts the new ones in one D1 batch. `publisherFor` gains the mirror: after it writes the game to the index, a game in scoresheet mode also has its placed scoresheet written with `replaceSheet`. A failed write is logged like a failed index write and the next publish rewrites everything.

- [ ] **Step 1: Write the failing tests (T3):**
  - `an imported game's events and players are mirrored`: import 5001 through `routeApi`; `readSheets` has one goal and one penalty for that game with the fixture's keys, clocks and player ids, the goal's on-ice lists, `placed: "none"`, and six players with their numbers and team titles.
  - `a refresh replaces the game's rows`: refresh with a gateway stub answering a detail with a second away goal; `readSheets` has two goals and one penalty for the game and no duplicates.
  - `a placement reaches the index`: deliver `goal.json` for clip 0 (as the existing scoresheet test does); the goal's row has `placed: "anchor"`, `videoMs: 0`, `clipIndex: 0`.
- [ ] **Step 2: Run** the file; see it fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the gate. Expected: pass.
- [ ] **Step 5: Commit** `feat(worker): mirror scoresheet events and players into D1`.

---

### Task 3: Plans and answers

**Files:**
- Create: `packages/contracts/src/question.ts`, `packages/domain/src/answer.ts`
- Modify: `packages/contracts/src/api.ts`, `packages/contracts/src/index.ts`, `packages/domain/src/index.ts`, `apps/worker/src/game/http.ts` (not-found stubs for the new group, as the `seasons` group has)
- Test: `packages/domain/test/answer.test.ts`

**Interfaces:**
- Produces, contracts:

```ts
PlanEvent = Literals(["goals", "assists", "points", "penalties", "on_ice_for", "on_ice_against"])
Strength  = Literals(["power_play", "short_handed", "empty_net"])
Plan      = { event: PlanEvent, playerNumber: NullOr(JerseyNumber), team: NullOr(String), lastGames: NullOr(Int 1..20),
              period: NullOr(Int), strength: NullOr(Strength), infraction: NullOr(String) }
AnswerRow = { gameId: String, gameName: String, date: NullOr(String), period: Int, clock: Clock, team: String,
              text: String, videoMs: NullOr(Int), precisionMs: NullOr(Int), clipIndex: NullOr(Int), placed: String }
PlanOptions = { teams: Array(String), numbers: Array(JerseyNumber), infractions: Array(String) }
Answer    = { plan: Plan, unsure: Array(String), count: Int, rows: Array(AnswerRow), gamesInScope: Int, notes: Array(String), options: PlanOptions }
AskedQuestion = { id: String, text: String, plan: Plan, by: String, at: Int }
```

Endpoints in a new `questions` group: `ask` `POST /questions` (payload `{ text: NonEmptyString }`, success `Answer`), `answer` `POST /answers` (payload `{ plan: Plan }`, success `Answer`), `recentQuestions` `GET /questions` (success `Array(AskedQuestion)`).

- Produces, domain (plain types mirroring the indexed rows, no workspace imports):

```ts
export interface AnswerGame { readonly id: string; readonly name: string; readonly date: string | null; readonly ready: boolean; readonly hasVideo: boolean }
export const answerPlan: (plan: PlanLike, games: ReadonlyArray<AnswerGame>, events: ReadonlyArray<EventLike>, players: ReadonlyArray<PlayerLike>) =>
  { readonly count: number; readonly rows: ReadonlyArray<RowLike>; readonly gamesInScope: number; readonly notes: ReadonlyArray<string> }
```

Row text, exact shapes: a goal is `#{scorer}` or `Unknown player`, then ` from #{a1}` and `, #{a2}` when there are assists, then ` (PP)`, ` (SH)`, ` (EN)` for flags; a penalty is `#{player}` or `Unknown player`, then `, {label}` when there is one, then `, {minutes} min` when there is one. Rows are ordered by game date, newest game first, then by period and clock within a game.

- [ ] **Step 1: Write the failing table test (T1)** `answers a plan from the mirrored scoresheets`, over one fixture of three games (two between the same teams, one with a third team; one game not ready; a number 9 on two teams; one goal with a null scorer; one goal with on-ice lists). One row per case, with literal counts and row texts:
  - goals by a number and team; the same with `lastGames: 1`; with `period: 3`; with `strength: "power_play"`;
  - assists by a player; points by a player (a goal and an assist in the same game count once each, 2);
  - penalties by a team; penalties with `infraction: "Tripping"` (case-insensitive);
  - `on_ice_for` and `on_ice_against` for a player (the two lists are not swapped);
  - a number worn on two teams with no team: both answered, note `#9 is worn on 2 teams. Pick a team.`;
  - `assists` with no player: count 0, note `Pick a player for this question.`;
  - the goal with a null scorer appears under a team-goals plan as `Unknown player` and never under a player plan;
  - a game with no video adds `{game name}: no video yet`; a game still processing adds `{game name}: still processing`; `gamesInScope` counts games, not rows.
- [ ] **Step 2: Run** `pnpm vitest run --project domain`; see it fail.
- [ ] **Step 3: Implement** `answer.ts` in small helpers (lint caps complexity at 10) and the contracts.
- [ ] **Step 4: Run** the gate and `pnpm coverage`. Expected: pass.
- [ ] **Step 5: Commit** `feat: plans and answers for scoresheet questions`.

---

### Task 4: The planner and the routes

**Files:**
- Create: `apps/worker/src/ask/planner.ts`, `apps/worker/src/ask/fixture-planner.ts`, `apps/worker/src/ask/ask-routes.ts`, `apps/worker/migrations/0004-questions.sql`, `apps/worker/fixtures/answers/plan-goals.json`
- Modify: `apps/worker/src/api-router.ts`, `apps/worker/src/games-index/schema.sql`
- Test: `apps/worker/test/ask-routes.test.ts`

**Interfaces:**
- Consumes: `readSheets`, `listGames`, `answerPlan`, `clefFor` (the existing Clef port), `Plan`, `Answer`.
- Produces:

```ts
export interface Planner { plan(text: string, options: PlanOptions): Promise<{ readonly plan: Plan; readonly unsure: ReadonlyArray<string> }> }
export const plannerFor: (env: Env) => Promise<Planner>      // the fixture planner when env.FIXTURES === "1"
export const planFrom: (answers: ClefResponse["answers"], options: PlanOptions) => { readonly plan: Plan; readonly unsure: ReadonlyArray<string> }
```

The real planner makes one Clef call with no video: `state` is the question's text, and seven pick-one questions, one per chip. Each offers the real choices plus `none`: `event` (the six events, described in a line each); `player` (each number in `options.numbers`, as `jersey number N`); `team` (each title in `options.teams`); `games` (`all`, and `1` to `10` as "the last N games"); `period` (`any`, `1`, `2`, `3`, `overtime`); `strength`; `infraction` (each label in `options.infractions`). Clef takes 2 to 255 choices; a question with fewer than two real choices is left out and its chip is null. `planFrom` reads the answers: a choice that is `none`, absent, or not among the offered options gives null; a confidence below 0.5 adds the chip's name to `unsure`; `event` falls back to `goals` and is marked unsure when missing. A failed Clef call gives the fallback plan (`goals`, everything else null) with every chip unsure.

The fixture planner needs no model: `goals`, `assists`, `points`, `penalt`, `on the ice` in the text choose the event; the first `#?\d{1,2}` is the player; `last (\d+)` is the games. Nothing is unsure.

Routes, answered by the Worker before the per-game route: `POST /api/questions` plans, answers, stores the question (`questions (id TEXT PRIMARY KEY, text TEXT NOT NULL, plan TEXT NOT NULL, by TEXT NOT NULL, at INTEGER NOT NULL)`) and returns the `Answer`; `POST /api/answers` answers a given plan and stores nothing; `GET /api/questions` returns the 20 newest. `options` in every answer are the team titles, numbers and penalty labels in the mirrored tables. An index failure answers 503 as the games list does.

- [ ] **Step 1: Write the failing tests (T4, T6):**
  - `planFrom reads a recorded Clef answer` (through `POST /api/questions` with the planner's Clef replaced by one returning `plan-goals.json`, a recorded-shape answer choosing `goals`, player `9` at 0.92, team `none`, games `3` at 0.41): after importing 5001, the answer's plan is `{ event: "goals", playerNumber: 9, team: null, lastGames: 3, period: null, strength: null, infraction: null }`, `unsure` is `["games"]`, `count` is 1 and the row's text is the fixture goal's literal.
  - `a choice that was not offered is dropped`: the recorded answer chooses player `42`; `playerNumber` is null and `unsure` includes `player`.
  - `a planner failure still answers`: the Clef stub rejects; the answer is for the fallback plan with every chip unsure and status 200.
  - `asked questions are listed newest first`: ask twice; `GET /api/questions` returns both, the second first, with the signed-in email as `by`; `POST /api/answers` does not add a third.
- [ ] **Step 2: Run** the file; see it fail.
- [ ] **Step 3: Implement.** Inject the planner into the route functions as an argument so tests pass a stub (the Workers test pool does not mock modules reliably).
- [ ] **Step 4: Run** the gate. Expected: pass.
- [ ] **Step 5: Commit** `feat(worker): plan a question with Clef and answer it from the index`.

---

### Task 5: The ask page

**Files:**
- Create: `apps/web/src/api/questions.ts`, and in `apps/web/src/features/ask/`: `ask-page.tsx`, `ask-form.tsx`, `plan-chips.tsx`, `answer-list.tsx`, `answer-row.tsx`, `recent-questions.tsx`, `ask-format.ts`
- Modify: `apps/web/src/shell/router.tsx` (route `/ask`), `apps/web/src/shell/shell.tsx` (nav link `Ask`)
- Test: `apps/web/test/ask-page.test.tsx`

**Interfaces:**
- Consumes: `ask`, `answer`, `recentQuestions`, `listClips` on the typed client; `ClipPlayer` (it already seeks to `startAtMs`).
- Produces: `useAsk()`, `useAnswer()`, `useRecentQuestions()`; `AskPage`.

The page: a `Question` field and an `Ask` button; then the chips, each a select over the answer's `options` (and the fixed choices for `Event`, `Games`, `Period`, `Strength`) with an empty choice; a chip named in `unsure` shows `Check this`. Changing a chip posts the edited plan to `answer` and replaces the answer; it does not call `ask`. Below: the count line, the scope line, any notes, then one row per `AnswerRow` with the game name, date, `P{period} {clock}` (`OT` for period 4 and later), the row text and its placement text (the game page's formatter). A placed row is a button: it loads that game's clip in one player above the list and starts it at the offset in Global Constraints. An unplaced row is not a button. Under the answer, the 20 recent questions; clicking one fills the field and asks it again.

- [ ] **Step 1: Write the failing test (T5)**, in the style of `apps/web/test/import-page.test.tsx` (the API mocked at `fetch`): `asks a question, edits a chip and plays a row`. Type `goals by 9`, press `Ask`; assert the `Player` chip shows `9`, the `Games` chip shows `Check this`, the count line reads `2 goals`, the scope line `3 games in Strix`, and two rows with their literal texts. Change `Period` to `3`; assert a request went to `/api/answers` with the edited plan and none to `/api/questions`, and the count line now reads `1 goal`. Click the placed row (`videoMs: 100000`, `clipIndex: 4`, clip start `100000`); assert the player's `src` ends `/clips/4/view.mp4`. A second case, `an unplaced row cannot be played`: its row contains `Not placed` and is not a button.
- [ ] **Step 2: Run** `pnpm vitest run --project web-dom apps/web/test/ask-page.test.tsx`; see it fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the gate, then `pnpm dev`: import 5001, start it, open `/ask`, ask `goals by 9`, and see one goal for #9 of the away team that plays.
- [ ] **Step 5: Commit** `feat(web): ask a scoresheet question`.

---

## After this plan

Deploying runs two D1 migrations (`0003-sheet-index.sql`, `0004-questions.sql`). Games imported before it have no mirrored rows until they next publish a change; pressing Refresh scoresheet on each does it. The real test is Andrew's: five questions on three real games, counts checked against GameSheet.
