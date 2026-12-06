# Strix: plain-language questions about finished games, design

Date: 2026-12-06. Status: draft for Andrew's approval. Builds on
`2026-10-21-strix-design.md`; anything not changed here stands.

## Intent

A scoresheet records goals, assists and penalties. Coaches and players also care about the
plays in between: clearing the front of the net, steering an opposing player off the puck,
winning a board battle. Nobody records those, and each team has its own words for them.

This adds a second job to Strix, for finished games only. Someone types a question in plain
words about one game or several ("how good is #76 at clearing the front of the net?") and gets
back the moments it happened, as playable clips with a count. The scoresheet from GameSheet
answers what it already records. LiveBarn video, checked by Clef against a dictionary of plays,
answers the rest.

It is an internal proof for Andrew and PMs, in the existing Strix app. The live scorer (goals,
assists, penalties, later hits and rule-book penalties) is a separate project and stays on its
existing plan.

## Goals

- Pick a finished game from a season's game list and import its scoresheet, both lineups with
  names and numbers, and its LiveBarn rink surface. Video is added by hand for now.
- Line video time up with period and clock, so every scoresheet event is a clip you can jump to.
- A dictionary of plays: a starter set that ships with Strix, editable and extendable in the app.
- An ask box. A question returns a count and the clips behind it, each with its confidence.
  Moments where the player could not be identified are listed separately, never counted.
- Dictionary entries known when a game is processed are checked then, so questions about them
  are instant. A new or edited entry scans only the games asked about, then is remembered.
- A thumbs up or down on every returned clip, kept forever. That is the labelled data a later
  training run needs.

## Non-goals

- Live games. Questions are about finished games with a scoresheet.
- Anything in watch-web or the stats widget. They are data sources here, not places this ships.
- Ratings, rankings, percentages across players, or written scouting reports.
- Training or fine-tuning a model. The data is kept; no training runs.
- Tracking a player continuously through a game, or knowing who is on the ice at all times.
- A scraper for building dictionaries. The starter set is written by hand.
- Linking one player across seasons or teams. Same player means same GameSheet player id.
- Strix signing in to LiveBarn. Checking that video exists and pulling it automatically both
  need that, and it needs a LiveBarn backend change first. It is the stage after this project.
- LiveBarn subscriber entitlement checks. Access stays the Strix allowlist.

## Anti-goals

- **No number without its clips.** Every count is the length of a list the person can watch.
- **A misread jersey is never counted silently.** Below the player bar, a moment goes to
  "couldn't identify", not to anyone's total.
- **The scoresheet is the truth for what it records.** The model never overrides a goal,
  assist or penalty on it, and is never asked to find one for a finished game except to line
  the video up.
- **The text model never writes a number.** It only turns the question into a plan. Code counts.
- **Editing a dictionary entry never rewrites old answers.** Entries are versioned; answers
  belong to the version that produced them.
- The live path keeps its rule that the model must not see a scoreboard. Nothing here feeds
  scoresheet or clock data into a live classification.

## Facts the design is built on

Checked in the repos on 2026-12-06. The Clef facts in the 2026-10-21 design still apply.

| Fact | Where | Consequence |
|---|---|---|
| Strix has pass 1 only: 30 s clips, one Clef call each, goals, penalties, goalie changes, shot counts. Placement, attribution and period inference are designed, not built. | `apps/worker/src/classify` | Cutting 10 s sub-windows with the MEDIA binding is built by this project and shared with the live plan. |
| A Clef call takes up to 64 typed questions, each a plain-language description. Pass 1 uses 11. | 2026-10-21 design | A dictionary entry is one more question. No training is needed to start. |
| GameSheet's Data Gateway serves a game's box score at `/games/{gameId}/boxscore/v4` and its detail (teams, schedule, `broadcasters`), authenticated with an `X-Gamesheet-Consumer-Apikey` header. | `stats-widget/lib/makeGetDataRequest.ts`, `app-stats-widget-next` | Strix reads the scoresheet the way the stats widget does. |
| The LiveBarn surface for a game is `data.broadcasterSurfaceId` on the Firestore root game doc; a few hundred games also carry `broadcasters.livebarn.{surfaceId, vodUrl}` through the gateway. ENG-5888 is due to replace the Firestore read. | `app-stats-widget-next/apps/stats-widget/docs/constraints.md`, `lib/broadcaster-surface-ids.ts` | One game id is enough to find the video. The Firestore read sits behind one small interface. |
| The new stats widget lists a season's games from the Data Gateway and reads each game's surface id from Firestore in batches. | `app-stats-widget-next/apps/stats-widget/app/api/unified-games`, `lib/broadcaster-surface-ids.ts` | The season list with a Surface badge copies a working pattern. |
| A game's time on LiveBarn is `https://livebarn.com/en/video/{surface}/{YYYY-MM-DD}/{HH:mm}` at the venue's local date and time. LiveBarn recordings can be downloaded by a signed-in subscriber. | `app-stats-widget-next` `docs/constraints.md`; `livebarn-watch-web` `mediaFileDownload` | Each listed game links straight to its video on LiveBarn, where a person downloads it. |
| Every LiveBarn API call, including "what was recorded on this surface this day" (`/api/v2.0.0/media/day/...`) and reading VOD, needs a signed-in user's token bound to a device key. The backend accepts sign-in redirects only from addresses it knows. Reading VOD holds one of the account's streaming slots. | `livebarn-watch-web/src/app/services/apiClient.ts`, `surfaceService.ts`, `vodStreamService.ts` | Strix cannot check for video or pull it without a LiveBarn backend change. Staged for later. |
| LiveBarn streams carry timed `score` frames with the scoreboard's period, clock, clock status, score and horn, where the rink's scoreboard is connected. | `livebarn-watch-web/src/app/player/shared/types/streamMetadata.ts`, `parseScoreFrame.ts` | Would map video time to period and clock exactly. Unknown whether a downloaded recording keeps them: the spike checks. |
| GameSheet records who was on the ice only at goals (`games.plus_minus`), and shots almost never name a shooter. | `gamesheet-data-model` skill | For a dictionary play, the player has to be read off the video. |

## How a game comes in

A new import screen takes a GameSheet season id and lists that season's finished games: date,
teams, score, and a **Surface** badge when GameSheet has a LiveBarn surface for the game. A
game with a surface has a link that opens its time on LiveBarn. The list also marks games
already in Strix.

Importing a game from the list:

1. Reads the game detail and box score from the Data Gateway and stores them as a scoresheet
   snapshot: teams, scheduled start, venue time zone, both lineups (number, name, position,
   GameSheet player id), goals, penalties, goalie shifts. Snapshots are never edited; "Refresh
   scoresheet" stores a new one.
2. Records the LiveBarn surface: the gateway's `broadcasters.livebarn.surfaceId` if present,
   else `data.broadcasterSurfaceId` from Firestore.
3. Fills both rosters from the lineups. The one-line jersey description per team is still typed
   by a person; GameSheet does not have it.
4. Waits for its video. A person downloads the recordings from LiveBarn, joins them into one
   file, uploads it to the bucket and pastes the URL, as `docs/runbooks/source-video.md`
   describes today. The runbook gains the LiveBarn steps. The slicer is unchanged.

For the proof, Andrew picks a season he knows has LiveBarn video.

A game imported this way runs in a third mode, **scoresheet**, beside auto and review. Pass 1
still runs, but its goals and penalties are kept only as anchors for the clock track. They are
not listed as events or drafts and have no accept or reject. The game's event list is the
scoresheet's events.

Two new secrets, supplied by Andrew: the Data Gateway URL and consumer API key, and a read-only
Firestore credential. This puts company game data and video on Andrew's personal Cloudflare
account, behind the existing Access allowlist. That is Andrew's decision to make and to clear.

### The stage after this project: Connect LiveBarn

Not built here; written down so the import screen leaves room for it. Once LiveBarn's backend
accepts sign-in from Strix's address, a "Connect LiveBarn" button signs in once with a paid
account. The list then gains a **Video** badge (LiveBarn's recordings for that surface and day
cover the game's time) and import reads the recordings itself, in order, as one timeline.

## Lining video up with the clock

Domain code builds a clock track for each game: a mapping from video time to period and clock,
in segments, each with a stated precision. Sources, most trusted first:

1. **Score frames in the video**, if the spike finds that downloaded recordings keep them. The
   slicer pulls them out as it slices and reports them with each clip. Precision is about a
   second. If they are not there, this source waits for Connect LiveBarn.
2. **Scoresheet anchors.** Each scoresheet goal and penalty is matched, in order, to a goal or
   penalty that pass 1 found for the same team. Between anchors the clock is interpolated and
   marked approximate. An event with no match on either side stays unmatched and is shown as
   such.
Period markers set by a person, from the first design, become a third source when the live
plan builds them. This project does not.

Every scoresheet event then has a video time and a precision, or is marked "not placed". With
no track at all, clips show video offset only and questions still work.

## The dictionary

An entry has: a name, aliases (the words people actually say), a description written as things
visible on the ice, optional named outcomes with their own descriptions (for example "won" and
"lost"), a version, a status (active, draft, retired) and its author. Entries live in D1, shared
by all games. Saving an edit makes a new version. At most 48 entries are active at once, so the
dictionary and the 11 pass-1 questions fit one Clef call.

A new version starts clean: games are checked again for it, and thumbs given to the old
version's moments do not carry over, because the play they judged has been redefined. The old
moments and their verdicts are kept for the export. The editor says how many confirmed clips
belong to the version being replaced before it saves.

Strix ships a starter set of about 15 to 20 entries, written by hand from public coaching
glossaries and read by Andrew before first use. Likely members: net-front clear, zone clear,
blocked shot, takeaway, giveaway, controlled zone entry, dump-in, zone exit, body check, board
battle, odd-man rush, breakaway, screen, rebound recovery, backcheck, forecheck pressure.

## Checking video for a play

Three steps, each stored with its raw answer, append-only.

1. **Spot.** On the 480p clip, one yes/no question per active entry: does this happen in the
   clip. For new games these ride on the pass-1 call. Clips that are not live play are skipped.
2. **Place.** For each clip at or above the `draft` threshold, the 720p clip is cut into three
   10-second windows and the question is asked on each, with a pick-one for which team's player
   did it. Every window at or above `draft` is a moment, so one clip can hold up to three.
   Neighbouring windows for the same entry and team are one continuous play and merge into one
   moment, keeping the higher confidence and the earlier time. The same rule merges moments
   across the 5-second overlap between adjacent clips.
3. **Identify and judge.** On that window, with that team's lineup for that game: a pick-one
   over the lineup's jersey numbers plus "cannot tell", and, when the entry has outcomes, a
   pick-one over them.

The result is a **moment**: entry and version, game, video time and precision, team, player
(number and GameSheet player id) with its confidence, outcome with its confidence, and period
and clock from the clock track.

Three new thresholds, added to the game's existing ones with defaults in code:

| Name | Default | Meaning |
|---|---|---|
| `play` | 60 | a moment counts as the play only at or above this, on its placed window. Between `draft` and `play` it is kept and shown only under "weaker matches". |
| `player` | 70 | a player is attached only at or above this |
| `outcome` | 60 | an outcome is attached only at or above this |

A row shows the play confidence. A counted moment with no outcome above the bar still counts in
the total and is shown as "unclear", outside won and lost.

**Scanning on demand.** When a question needs an entry version that a game has not been checked
for, Strix runs the three steps for that entry over that game's live-play clips, shows progress,
and keeps the result. About 360 calls and a few minutes per game.

**A closer look for a named player.** When a question names a player and some of that team's
moments have no player attached, Strix asks one targeted yes/no on each: is this #76 of that
team. Answers at or above the `player` threshold attach the player. The result is kept.

## Asking a question

The ask box takes free text. A text model on the Workers AI binding turns it into a **plan**,
validated against a schema: the kind (a scoresheet question or a play question), the dictionary
entry, the player or team, the games (named, or by team, date range or "last N"), the period
and the outcome wanted. Player and team resolve against the lineups of the games in scope.

The plan is shown above the answer as editable chips, so a misreading is visible and fixable:

```
Ask   [ how good is 76 at clearing the front of the net            ]

Play: net-front clear ▾   Player: #76 J. Smith, Rockets ▾   Games: last 3 ▾

14 found · 9 won · 5 lost

  ▶ Nov 28  P2 08:14   won    92%   👍 👎
  ▶ Nov 28  P3 14:40   lost   81%   👍 👎
  ▶ Dec 02  P1 03:22   won    77%   👍 👎
  ...

Couldn't identify the player (2)
  ▶ Dec 02  P2 11:05   Rockets, net-front clear   88%   [ That's #76 ] 👎

Dec 05 vs Chiefs: scanning for "net-front clear", 61%
```

- **Scoresheet questions** ("how many power-play goals did #76 score in the last five games")
  are answered from the snapshots. Each row links to its clip through the clock track.
- **Play questions** read stored moments. A game not yet checked for that entry scans while the
  rest of the answer shows.
- **No matching entry.** Strix drafts one from the question (name, description, outcomes) and
  shows it to edit and confirm. Nothing scans until it is confirmed.
- **The count** is moments at or above `play` with the player attached, minus those thumbed
  down, plus those a person confirmed. The wording around the numbers is a template, not model
  output.
- **Games in scope are games already imported into Strix.** "Last 3" means the last three
  imported games that fit, and the answer says so ("3 games in Strix"). Strix does not read a
  team's schedule or import games on its own.
- Games in scope with no video, or still processing, are named in the answer.

Thumbs and "that's #76" are verdicts on a moment: append-only, with who and when, like event
verdicts. The JSONL export gains moments with their verdicts, the entry text they were judged
against and the raw answers.

## Screens

- `/ask`: the ask box, plan chips, answer, and recent questions.
- `/dictionary`: entries, the editor, versions, and how many games each version has been
  checked on.
- Game page: a scoresheet panel listing GameSheet's events with jump-to-clip, and moments
  marked on the timeline strip.
- `/import`: the season id field and the season's game list with badges, links and Import.

## Storage

Moments, their raw answers and their verdicts live in the game's Durable Object, like events.
A copy of each moment's queryable fields is kept in D1 so a question across games is one query.
D1 also holds the dictionary, questions asked (text, plan, who, when) and, on the games index,
the GameSheet game id and LiveBarn surface.

## What this builds from the first design

Only URL ingest and pass 1 exist in the code. This project builds the pieces it needs itself,
shaped so the live plan can reuse them, and waits for nothing:

- Cutting 10-second windows from a 720p clip with the MEDIA binding.
- Verdicts, for moments only. Event verdicts stay with the live plan.
- A JSONL export of moments. The event export stays with the live plan.
- The new thresholds as defaults in code. The settings screen stays with the live plan.

It does not build file upload, review mode, period inference or period markers.

## Approaches considered

- **A. Dictionary as Clef questions, checked ahead, filled in on demand.** Chosen by Andrew.
  Instant for known entries, a few minutes per game the first time for new ones, a calibrated
  confidence on every clip, and review verdicts that become training data.
- **B. Scan only when asked.** The same without checking ahead. Simpler, but every first
  question waits minutes per game and a ten-game question is a long wait.
- **C. Describe every clip in words, then search the words.** Any question, no dictionary,
  always instant. Finds only what the description mentioned, has no honest confidence and
  invents jersey numbers, which works against the point of the feature.
- **Training the model on the terms.** Not now: there is nothing labelled to train on. A's
  verdicts produce it.

## Build order

0. **Spike, thrown away.** One real game downloaded from LiveBarn, by hand. Does the download
   keep score frames? On LiveBarn footage, can Clef spot two starter entries, and how often
   does it read the right number at 720p? Which feed reads best? The answers set the
   thresholds and say whether the player part is worth building as designed.
1. The import screen: season list, Surface badge, LiveBarn link, snapshot, lineups, scoresheet
   panel.
2. Scoresheet mode, the clock track from anchors (and score frames if the spike found them),
   scoresheet events as clips.
3. Dictionary in D1 with its screen and the starter set; spotting on pass 1.
4. Place, identify and judge; moments on the game page.
5. The ask page: plans, scoresheet questions, play questions over checked games.
6. Scanning on demand, drafting a new entry from a question, the closer look for a named player.
7. Verdicts on moments and the export.

## What success looks like (my proposal)

On three real imported games, a PM asks the #76 question and two others without help. On
review, at least 8 in 10 counted clips show the play asked about, and fewer than 1 in 10 are
credited to the wrong player. Scoresheet questions are right every time, because they are read,
not guessed.

## Left to the builder

- Which Workers AI text model writes the plan, and its prompt. It sits behind one interface.
- The matching used for scoresheet anchors, and how precision is worked out between them.
- The Data Gateway calls for a season's games; the new stats widget shows the shapes.
- How score frames are pulled out in the slicer and attached to clips, if the spike finds them.
- Whether dictionary questions share the pass-1 call or get their own call per clip, decided by
  measuring pass-1 accuracy with and without them on recorded fixtures.
- D1 tables, the Durable Object tables, and how the D1 copy of moments is kept in step.
- Scan concurrency and what a failed scan looks like.
- Components, layout details and keyboard shortcuts on the new screens.
- Tests, following the repo's existing approach and gates.

## Decisions Andrew made

1. The live scorer stays; this is for finished games.
2. An answer is clips with a count, not a rating and not a written report.
3. It is an internal proof in Strix.
4. Approach A.
5. A game comes in by GameSheet data: the surface id is in Firestore with the live game data.
6. Games are picked from a season's list, with a badge for an attached surface.
7. LiveBarn is staged: video is downloaded and added by hand for the proof, on a season known to
   have video. Automatic video waits for a LiveBarn backend change, which PMs will understand.
8. The dictionary may be written by users or pre-built; training can come later.

## Calls I made (Claude), for Andrew to check

- Two projects, not one: the live scorer is untouched by this design.
- The player in a question is resolved against GameSheet lineups, never free text.
- The plan is shown as editable chips, and the text model writes no numbers.
- A new term is drafted by Strix and confirmed by a person before anything scans.
- Entries are versioned; at most 48 active.
- The starter set is hand-written from public glossaries, about 15 to 20 entries; no scraper.
- Three steps (spot, place, identify and judge) with `play` 60, `player` 70 and `outcome` 60.
- One clip can hold up to three moments; neighbouring windows and clip overlaps merge.
- An imported game runs in a scoresheet mode where pass-1 goals and penalties are anchors only.
- Questions cover games already imported into Strix, and the answer says how many.
- Thumbs do not carry over to a new version of an entry.
- This project builds its own window cutting, moment verdicts and moment export rather than
  waiting for the live plan.
- The targeted yes/no for a named player on unidentified moments.
- The clock track's three sources and their order; unmatched scoresheet events stay unplaced.
- The list links each game to its time on LiveBarn and marks games already in Strix.
- Connect LiveBarn (Video badge, automatic video) is described but not built here.
- Moments live in the game's Durable Object with a queryable copy in D1.
- The spike comes first and can change the thresholds or the player step.
- The success bar above.
