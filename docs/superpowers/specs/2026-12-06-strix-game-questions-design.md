# Strix: plain-language questions about finished games, design

Date: 2026-12-06, revised the same day after the spike. Status: revision for Andrew's approval.
Builds on `2026-10-21-strix-design.md`; anything not changed here stands.

What changed in this revision: the spike on one real game
(`2026-12-06-spike-results.md`) showed that LiveBarn video carries the GameSheet game and a
readable scoreboard inside it, that Clef cannot see a goal, a team or a jersey number on
LiveBarn *video*, and that it reads jersey numbers from *still frames* without making any up.
So lining video up with the scoresheet is now the easy part, and finding plays in video is
unproven and gated behind a second spike.

Identifying a player changed twice. Still frames read a number only when the player is near
the camera, which leaves out the far end of the ice and most dark jerseys, and zooming a
recording adds no detail. So Andrew decided players are **tracked**: read the number when it
is readable, follow the player through the shift, and credit the play to the track. That is a
committed build step with its own compute, not gated on a spike.

Build-order steps 1 and 2 are built and on `main`
(`docs/superpowers/plans/2026-12-06-strix-season-import-and-scoresheet.md`).

## Intent

A scoresheet records goals, assists and penalties. Coaches and players also care about the
plays in between: clearing the front of the net, steering an opposing player off the puck,
winning a board battle. Nobody records those, and each team has its own words for them.

This adds a second job to Strix, for finished games only. Someone types a question in plain
words about one game or several and gets back the moments it happened, as playable clips with
a count.

It comes in two parts, because the spike split them:

- **Part 1, proven: questions the scoresheet can answer, with the exact clip.** "Show me every
  goal #61 scored in the last three games." "Every penalty we took in the third." "Every goal
  #9 was on the ice for." The answer is read from GameSheet and each row plays the right
  seconds of video.
- **Part 2, unproven: plays nobody records.** "How good is #76 at clearing the front of the
  net?" A dictionary says what a play looks like; something has to find it in the video, and
  something has to say who did it. Who did it is answered by tracking every skater through the
  game. Finding the play is still open: the spike says Clef on plain LiveBarn video will not,
  and a second spike decides how.

It is an internal proof for Andrew and PMs, in the existing Strix app. The live scorer (goals,
assists, penalties, later hits and rule-book penalties) is a separate project and stays on its
existing plan.

## Goals

- Pick a finished game from a season's game list and import its scoresheet, both lineups with
  names and numbers, and its LiveBarn rink surface. Video is added by hand for now. Built.
- Line video time up with period and clock from the data inside the video, so every scoresheet
  event is a clip that starts at the right second.
- An ask box. A question returns a count and the clips behind it. The scoresheet answers
  first; nothing about it is guessed.
- Every skater followed through every shift, with a jersey number attached to the whole shift
  from the frames where it can be read, so a play at the far end can still be credited.
- A dictionary of plays: a starter set that ships with Strix, editable and extendable in the app.
- For plays: each clip carries its confidence, and moments where the player could not be
  identified are listed separately, never counted.
- A thumbs up or down on every returned clip, kept forever. That is the labelled data a later
  training run needs.

## Non-goals

- Live games. Questions are about finished games with a scoresheet.
- Anything in watch-web or the stats widget. They are data sources here, not places this ships.
- Ratings, rankings, percentages across players, or written scouting reports.
- Training or fine-tuning a model. The data is kept; no training runs.
- Tracking during a live game. Players are tracked in finished games only.
- Speed, distance, ice time or any other statistic made from the tracks themselves. Tracks
  exist to say who did a play.
- A scraper for building dictionaries. The starter set is written by hand.
- Linking one player across seasons or teams. Same player means same GameSheet player id.
- Strix signing in to LiveBarn. Checking that video exists and pulling it automatically both
  need that, and it needs a LiveBarn backend change first. It is the stage after this project.
- LiveBarn subscriber entitlement checks. Access stays the Strix allowlist.

## Anti-goals

- **No number without its clips.** Every count is the length of a list the person can watch.
- **A misread jersey is never counted silently.** Below the player bar, a moment goes to
  "couldn't identify", not to anyone's total.
- **A count of plays is a floor while any moment has no player, and says so.** An answer never
  reads as "all of them" unless every moment found was credited.
- **A track's number is never a guess.** It comes from a read, from GameSheet's on-ice list, or
  from a person, and the moment says which.
- **The scoresheet is the truth for what it records.** The model never overrides a goal,
  assist or penalty on it.
- **The text model never writes a number.** It only turns the question into a plan. Code counts.
- **Editing a dictionary entry never rewrites old answers.** Entries are versioned; answers
  belong to the version that produced them.
- The live path keeps its rule that the model must not see a scoreboard. Nothing here feeds
  scoresheet or clock data into a live classification.

## Facts the design is built on

Rows marked *spike* were measured on one game at one rink (GameSheet 3073879, LiveBarn surface
71, AUTO feed). They are first readings, not rates.

| Fact | Where | Consequence |
|---|---|---|
| Strix has pass 1 only: 30 s clips, one Clef call each, goals, penalties, goalie changes, shot counts. | `apps/worker/src/classify` | Anything finer is built by this project. |
| GameSheet's Data Gateway serves a season's finished games and each game's detail, authenticated with an `X-Gamesheet-Consumer-Apikey` header. | `apps/worker/src/gamesheet/gateway.ts` | Built: the season list and import read it. |
| The LiveBarn surface for a game is `data.broadcasterSurfaceId` on the Firestore root game doc; some games also carry `broadcasters.livebarn.surfaceId` through the gateway. | `apps/worker/src/gamesheet/surfaces.ts` | Built: one game id finds the video. |
| GameSheet records who was on the ice at each goal (`games.plus_minus`, the `plus` and `minus` lists on a goal). Shots almost never name a shooter. | `gamesheet-data-model` skill | "Goals #9 was on the ice for" is a scoresheet question. For any other play, the player has to be read off the video. |
| *Spike.* LiveBarn video has a data track, in the stream and in a downloaded recording. About once a second it carries a JPEG snapshot of the rink's physical scoreboard. Every 2.5 s it carries a wall-clock timestamp and the live GameSheet game: `scheduled_game_id`, score by period, every goal and penalty with jersey numbers, period and clock (`"01:13:57"`), and `realTime`, the moment it was entered. | spike results; `livebarn-watch-web` `parseScoreFrame.ts` | The video says which game it is and when each event was entered. Lining up needs no model. |
| *Spike.* Frame timestamps map video time to wall-clock time to within 0.1 s. The scorekeeper's entry trails the real goal: a median of 16 s after the board's score changes, from 6 s up to 2 minutes. On the snapshots, the score digits change and the clock stops at the goal: a crude detector found the real moment for 18 of 24 goals to within a few seconds. | spike results | Entry time places an event to about a minute. The scoreboard snapshots tighten it to seconds. |
| *Spike.* GameSheet's clock counts down, and the scoresheet clock equals what the board shows. | spike results | `elapsedInPeriodSec` is right as built. |
| *Spike.* Clef shrinks video to a fixed size: 720p and 1080p cost the same tokens and answer the same. On 20 s windows containing a goal it scored the goal question 7 to 40 (ordinary play: 9 to 38), picked the scoring team at chance, and answered "cannot tell" for the scorer 18 times of 18. | spike results | Clef on plain LiveBarn video cannot be the thing that finds plays or players. |
| *Spike.* Clef reads jersey numbers from still frames. Asked "is number N visible" on 1080p stills, it never said yes to a number nobody wears (0 of 4,428). It saw the scorer's number for 7 of 18 goals on whole frames and 10 of 18 when each frame was cut into four overlapping tiles. Light jerseys read far better than dark. | spike results | This is how a track gets its number: trustworthy when it answers, and it only has to answer once per shift. |
| *Spike.* Clef tells live play (90 to 94) from not-live on video, but mislabels which kind of not-live. | spike results | "Live play" is usable as a filter; finer game states are not. |
| *Estimate from the spike's frames, not measured.* At the far net a skater is about 35 pixels tall in the 1080p AUTO picture, so a number is 6 to 8 pixels. | spike frames | No amount of zooming reads it. The number has to come from another moment in the same shift. |
| LiveBarn offers two feeds per surface: AUTO, which pans with play, and PANO, which does not move and shows the whole ice. The spike pulled AUTO only. How PANO's picture size compares, and whether AUTO is cut from the same camera, is not known. | LiveBarn player; `livebarn-watch-web` feed modes | Tracking wants the feed that never loses a player. Checked first thing in the tracking step. |
| Strix has no GPU. Clef runs on Workers AI; the slicer container is CPU only. | `apps/worker/wrangler.jsonc` | Finding and following every skater in every frame needs compute Strix does not have yet. |
| A LiveBarn recording is downloaded from the watch page (Download, then the 30-minute clip), one file per half-hour slot, against a per-account quota of minutes. The page fetches the file itself, so leaving the page loses it. | spike | The runbook's hand download works; it is one file at a time. |
| Every LiveBarn API call needs a signed-in user's token bound to a device key, and the backend accepts sign-in only from addresses it knows. | `livebarn-watch-web/src/app/services` | Strix cannot list or pull video on its own without a LiveBarn backend change. Staged for later. |

## How a game comes in

Built. An import screen takes a GameSheet season id and lists that season's finished games:
date, teams, score, a **Surface** badge, a link that opens the game's time on LiveBarn, and
whether the game is already in Strix. Importing stores a scoresheet snapshot (never edited;
"Refresh scoresheet" stores a new one), records the surface, fills both rosters, and waits for
video. A person downloads the recordings from LiveBarn, joins them, uploads the file and pastes
the URL, as `docs/runbooks/source-video.md` describes. The game runs in **scoresheet** mode: its
event list is the scoresheet's events.

Changed by the spike:

- **The slicer reads the video's data track.** As it slices, it pulls out the timestamps, the
  embedded GameSheet game and the scoreboard snapshots, and reports them with each clip.
- **The video checks itself against the game.** If the embedded `scheduled_game_id` is not the
  imported game's id, the game page says so plainly before anything is trusted. A video with
  no data track is still accepted; it falls back to model anchors (below).
- **The snapshot gains what the first plan left out** and the next steps need: venue time zone,
  player position, goalie shifts, and each goal's on-ice lists.
- **A game can have two recordings**, AUTO and PANO, of the same time. Tracking needs PANO; a
  game with only AUTO still answers scoresheet questions.

Two secrets, supplied by Andrew: the Data Gateway URL and key, and a read-only Firestore
credential. This puts company game data and video on Andrew's personal Cloudflare account,
behind the existing Access allowlist. That is Andrew's decision to make and to clear.

### The stage after this project: Connect LiveBarn

Not built here. Once LiveBarn's backend accepts sign-in from Strix's address, a "Connect
LiveBarn" button signs in once with a paid account. The list then gains a **Video** badge and
import reads the recordings itself. Because a recording names its own GameSheet game, that
stage could also run the other way: point Strix at a rink and a time, and it finds the game.

## Lining video up with the clock

Every scoresheet goal and penalty gets a video time and a stated precision, or is marked "not
placed". Sources, best first:

1. **The scoreboard in the video.** Near an event's entry time, find where the board shows that
   event's period clock: for a goal, where the score ticks up and the clock sits at the
   scoresheet's clock. Precision: a few seconds. Shown as `±3s`.
2. **The entry time in the video.** The event's `realTime`, turned into video time through the
   frame timestamps. The event happened before this, usually within half a minute. The clip
   starts 45 s before the entry and the row is shown as `within 1 min`.
3. **Model anchors.** For video with no data track: what the first plan built. Each scoresheet
   event is matched in order to a goal or penalty pass 1 found. The spike says pass 1 will find
   few goals on LiveBarn footage, so expect most rows "not placed" on this path.

A clip for a scoresheet event starts 12 s before its placed time and runs 20 s, so the play
that led to it is in view.

The same data gives the reverse mapping, video time to period and clock, for any moment in
the game: the nearest board reading, or the entry times around it.

## Asking a question

The ask box takes free text. A text model on the Workers AI binding turns it into a **plan**,
validated against a schema: the kind (a scoresheet question or a play question), the player or
team, the games (named, or by team, date range or "last N"), the period, and for plays the
dictionary entry and the outcome wanted. Player and team resolve against the lineups of the
games in scope, never free text.

The plan is shown above the answer as editable chips, so a misreading is visible and fixable:

```
Ask   [ every goal 61 scored in the last three games              ]

Event: goals ▾   Player: #61, Glove Handles ▾   Games: last 3 in Strix ▾

7 goals

  ▶ Dec 05  P1 13:57   from #8                 ±3s
  ▶ Dec 05  P1 09:39   from #8                 ±3s
  ▶ Dec 05  P1 07:10   from #8                 within 1 min
  ▶ Dec 05  P2 07:57   from #0, #12            ±3s
  ...

Nov 28 at Dozers: no video yet
```

**Scoresheet questions** are answered from the snapshots, and each row plays its clip:

- goals, assists and points by a player or team;
- penalties taken, by player, team, infraction or length;
- goals by strength (power play, short-handed, empty net) and by period;
- goals a player was on the ice for, for and against.

Filters combine ("power-play goals against us in the third, last five games"). The count is the
number of rows. The wording around the numbers is a template, not model output.

**Play questions** read stored moments (Part 2). Each row says how its player was named, and
the count reads "at least" while any moment found has no player:

```
Play: net-front clear ▾   Player: #76 ▾   Games: last 3 in Strix ▾

At least 9 · 6 won · 2 lost · 1 unclear

  ▶ Nov 28  P2 08:14   won    #76, number read        👍 👎
  ▶ Nov 28  P3 14:40   lost   #76, from on-ice list   👍 👎
  ...

Couldn't identify the player (5)
  ▶ Dec 02  P2 11:05   Rockets, net-front clear   #76 or #4   [ That's #76 ] 👎
```

For both kinds: games in scope are games already imported into Strix, and the answer says so.
Games with no video, or still processing, are named. A question with no matching dictionary
entry makes Strix draft one (name, description, outcomes) for a person to edit and confirm;
nothing scans until it is confirmed.

Thumbs and "that's #76" are verdicts on a moment: append-only, with who and when.

## The dictionary

Unchanged in shape. An entry has: a name, aliases (the words people actually say), a description
written as things visible on the ice, optional named outcomes with their own descriptions (for
example "won" and "lost"), a version, a status (active, draft, retired) and its author. Entries
live in D1, shared by all games. Saving an edit makes a new version, which starts clean: games
are checked again, old thumbs stay with the old version, and the editor says how many confirmed
clips belong to the version being replaced.

New: an entry may name **where on the ice it happens** (in front of a net, along the boards,
at a blue line, anywhere). The second spike uses it to decide where to look.

Strix ships a starter set of about 15 to 20 entries, written by hand from public coaching
glossaries and read by Andrew before first use.

## Finding and judging a play (Part 2)

A **moment** is: entry and version, game, video time and precision, team, the numbers seen,
the player credited (if any), outcome, and period and clock from the lining-up above.

### Who did it: following players

Decided by Andrew after the spike. Every skater is followed through the game, and a play is
credited to the track that made it, not to a number read at that instant.

**Tracks.** A tracking service takes a game's PANO recording and returns tracks. A track is
one skater from stepping on the ice to stepping off: which team (by jersey colour), where he
is in the picture at each moment, and when the track starts and ends. Goalies and officials are
found too, and marked as such so they are never credited. The service runs on its own
GPU machine, outside Workers AI, and Strix talks to it the way it talks to the slicer: send a
recording, get results back as they are made.

**Numbers.** A track gets a jersey number, and through the lineup a GameSheet player, in one
of four ways. The moment keeps which one:

1. **Read.** Frames of the track where the player is large enough are cut out and Clef is asked
   "is number N visible", as in the spike, with two numbers nobody wears as a check. A number
   read at or above the `player` threshold (70) in at least two frames, with no other number
   read for that track, names the whole track.
2. **On-ice lists.** At every goal GameSheet lists who was on the ice. The tracks on the ice at
   that moment must be those players, so tracks already named are checked against the list and
   the rest are narrowed to the names left over.
3. **Elimination.** A team has one of each number. When all but one of a team's skaters on the
   ice are named, and the lineup leaves one player of that position, the last track is his.
4. **A person.** On the game page an unnamed track can be clicked and given a player from the
   lineup. One click names the shift.

A read that disagrees with an on-ice list is not settled by a rule: the track is left unnamed
and shown for a person.

**Crediting a play.** A moment has a place in the picture (from whatever spotted it). The play
is credited to the acting team's track at that place at that time. If two of that team's
tracks are there, the moment lists both players and goes to "couldn't identify", where a
person picks. If the track there has no number, the same.

**What is measured as it is built**, on the game from the spike. These shape the settings; they
are not a gate:

- how large a skater is at the far end of the PANO picture;
- how many shifts have at least one frame where the number can be read;
- how long a track holds one skater before it breaks or swaps;
- at GameSheet's on-ice lists, how many of the listed players tracking names, and how many it
  names wrong.

The last one is the honest score for this step, and it needs no labels from anyone.

### Spot: not settled

Something has to say "a net-front clear happens here". The spike rules out the first design's
way (one yes/no question per entry on each 480p clip). Three candidates, cheapest first:

- **A. Clef on a zoomed crop.** The PANO feed does not move, so the area in front of each net
  is the same pixels all game. Cut that area out at full size and ask the entry's question on
  the crop, only while play is live. Entries that happen at a known place (net front, a blue
  line) can be tried this way; entries that happen anywhere cannot.
- **B. A different model as the spotter.** A general video model on short zoomed windows, with
  Clef kept for the cheap yes/no work. More capable, slower, costs more, and its confidence is
  not calibrated.
- **C. A person marks the moment.** Someone watching presses a key when the play happens and
  picks the entry; Strix does the identifying, the judging and the counting. No model has to
  find anything, and every mark is a labelled example. It is the fallback that always works,
  and the least like the original ask.

Tracks may open a fourth way, not costed here: some plays are mostly geometry (a defender and
an attacker together in front of the net, then the attacker pushed out). Spike 2 looks at
whether track positions alone pick out candidates.

### Spike 2 decides

Throwaway, like the first. It needs what the first lacked: a person's labels. About 30 plays
of two entries (net-front clear, body check or board battle) marked on the game already pulled,
plus the same windows from the PANO feed.

It answers: does A find them, and with how many false alarms; does B; do track positions
narrow where to look; and is the track at the play the right player. The answers pick A, B or
C, set the thresholds, or say spotting should stop at C.

## Screens

- `/import`: built.
- Game page: the scoresheet panel (built), with each row's precision from the new sources, a
  notice if the video is not this game, and moments on the timeline strip once Part 2 exists.
  With tracks: a box on each skater in the player, his number when known, and "Who is this?"
  on a track with none.
- `/ask`: the ask box, plan chips, answer, and recent questions.
- `/dictionary`: entries, the editor, versions, and how many games each version has been
  checked on. Part 2.

## Storage

The data track's readings (timestamps, board snapshots or what was read from them, and the
embedded game's entry times) are stored with the game in its Durable Object. Scoresheet
snapshots and placements stay as built. A copy of what cross-game questions need (each
scoresheet event with its game, player ids, flags and placed video time) is kept in D1 so a
question across games is one query. Moments, when they exist, follow the same pattern. D1 also
holds the dictionary and the questions asked (text, plan, who, when).

Tracks are large (every skater's position several times a second for a whole game), so their
positions are stored as files in R2 beside the clips. The game's Durable Object holds one row
per track: team, start and end, the player and how he was named, and where its positions are.
Naming a track by hand is a verdict, append-only like the others.

## Approaches considered

For lining up, after the spike:

- **Read the data inside the video.** Chosen. Exact, free, no model.
- **Model anchors only**, as first built. Kept as the fallback for video with no data track.

For saying who did a play:

- **Follow every skater and name the track.** Chosen by Andrew. The only way to credit a play
  where the number cannot be read at that moment. Costs a tracking service and a GPU.
- **Read the number at the moment, on tiled still frames.** What the spike measured: never
  wrong, and blind to the far end and to most dark jerseys. Kept as how a track gets its number,
  not as the whole answer.
- **Zoom the video.** Rejected: a recording has no more detail than it was recorded with.
- **A person names every player.** Kept as the fallback for tracks nothing else can name.

For finding plays, the original choice stands in outline and changes in method:

- **A dictionary of plays as model questions, checked ahead, filled in on demand.** Chosen by
  Andrew before the spike. The dictionary and the "checked ahead, filled in on demand" shape
  stay. What asks the questions, and on what picture, is what Spike 2 decides.
- **Describe every clip in words, then search the words.** Still rejected: it finds only what
  the description mentioned and invents jersey numbers.
- **Training the model on the terms.** Still not now. Verdicts and, under candidate C, a
  person's marks are the data it would need.

## Build order

Done: the first spike; the import screen; scoresheet mode with model anchors.

3. **The data track.** The slicer reads it; the game stores it; the video is checked against
   the game; scoresheet events are placed from entry times, then from the scoreboard. The
   snapshot gains time zone, positions, goalie shifts and on-ice lists.
4. **The ask page for scoresheet questions.** Plans, chips, answers across imported games,
   every row an exact clip.
5. **Tracking.** A second recording per game (PANO); the tracking service and its GPU; tracks
   stored and drawn on the player; numbers from reads, on-ice lists and elimination; "Who is
   this?" for the rest; scored against GameSheet's on-ice lists.
6. **Spike 2**, thrown away: how plays are spotted. Needs about 30 plays labelled by Andrew.
7. **The dictionary**, its screen and the starter set.
8. **Spotting**, by whichever of A, B or C Spike 2 picks; moments credited to tracks; moments
   on the game page; play questions on the ask page.
9. **Verdicts on moments and the export.**

Steps 3, 4 and 5 do not wait for Spike 2. Steps 7 to 9 do. Spike 2 can run while 5 is built.

## What success looks like (my proposal)

**Part 1.** On three real imported games with LiveBarn video, a PM asks five scoresheet
questions without help. Every count matches GameSheet, and at least 9 in 10 clips show the
event they claim within the first ten seconds of playing.

**Tracking.** On the same games, at GameSheet's on-ice lists: at least 8 in 10 listed skaters
are named by a track without a person's help, and fewer than 1 in 20 tracks carry the wrong
player.

**Part 2**, if Spike 2 lets spotting go ahead. On the same games, for the #76 question: at
least 8 in 10 counted clips show the play asked about, and fewer than 1 in 10 are credited to
the wrong player.

## Left to the builder

- Which Workers AI text model writes the plan, and its prompt. It sits behind one interface.
- How the slicer pulls the data track out of a downloaded recording (it is an AMF data stream
  there, timed ID3 in the live stream) and what it sends back per clip.
- How the board's clock is read from a snapshot: comparing digit shapes, or asking Clef about
  the snapshot as an image. The spike only detected changes; it did not read digits.
- How "the board shows this clock" is searched for around an entry time, and what happens when
  two events share a stoppage.
- D1 tables, the Durable Object tables, and how the D1 copies are kept in step.
- The detector and the tracker, how many frames a second they run at, and how a shift's start
  and end are recognised at the bench.
- Where the tracking service runs and what it costs per game. Andrew approves the spend before
  anything is rented.
- Whether numbers are read from PANO frames, from the AUTO recording at the same instant, or
  both, once the two pictures have been compared.
- How large a skater must be before a frame is worth asking Clef about, and how many frames
  per track are asked.
- How the on-ice lists and elimination are applied when tracks are missing or split.
- Components, layout details and keyboard shortcuts on the new screens.
- Tests, following the repo's existing approach and gates.

## Decisions Andrew made

1. The live scorer stays; this is for finished games.
2. An answer is clips with a count, not a rating and not a written report.
3. It is an internal proof in Strix.
4. A dictionary of plays as model questions, checked ahead and filled in on demand.
5. A game comes in by GameSheet data: the surface id is in Firestore with the live game data.
6. Games are picked from a season's list, with a badge for an attached surface.
7. LiveBarn is staged: video is downloaded and added by hand for the proof. Automatic video
   waits for a LiveBarn backend change, which PMs will understand.
8. The dictionary may be written by users or pre-built; training can come later.
9. The spike was run by Claude through Chrome, on LiveBarn staging with the paid test account.
10. The design is revised for what the spike found.
11. Players are tracked: the number is read when it can be and carried through the shift. It is
    a committed build step after scoresheet questions, with its own GPU compute, and is not
    gated on measurements.

## Calls I made (Claude), for Andrew to check

New or changed in this revision:

- **Two parts.** Scoresheet questions with exact clips are built next; play questions wait for
  a second spike.
- **The ask page comes before the dictionary**, because it now has something proven to answer.
- **Three sources for lining up**, in the order scoreboard, entry time, model anchors, with the
  precision wording `±3s`, `within 1 min` and `Not placed`.
- **A clip starts 12 s before its placed time and runs 20 s**; 45 s before an entry time.
- **Scoresheet questions cover** goals, assists, points, penalties, strength, period and
  on-ice-for.
- **The video is checked against the game** by its embedded game id, and a mismatch is shown,
  not blocked.
- **Tracking is done on the PANO feed** by a separate service that Strix calls like the slicer.
- **A track is one skater for one shift**, and gets its number four ways, in this order of
  trust: a read (two frames at 70, two decoy numbers per call, no second number), GameSheet's
  on-ice lists, elimination within the lineup, a person's click.
- **A read that disagrees with an on-ice list leaves the track unnamed** for a person.
- **A play is credited to the acting team's track at the play's place**; two tracks there, or
  an unnamed one, goes to "couldn't identify".
- **Play counts read "at least" while any moment has no player.**
- **Tracking is scored against GameSheet's on-ice lists**, which needs no labelling.
- **Tracks are for crediting plays only**: no speed, distance or ice-time numbers.
- **Track positions live in R2**; one row per track in the game's Durable Object.
- **The GPU spend is approved by Andrew before anything is rented.**
- **Spot is open**, with three candidates and a second spike to choose. Candidate C (a person
  marks the moment) is the fallback. Spike 2 also checks whether track positions alone pick
  out candidate plays.
- **A dictionary entry may say where on the ice it happens.**
- **Spike 2 needs about 30 plays labelled by Andrew**; I cannot label net-front clears reliably.
- **The snapshot gains** time zone, positions, goalie shifts and on-ice lists.
- **The success bars** above.

Carried over unchanged: the player in a question resolves against GameSheet lineups; the plan
is shown as editable chips and the text model writes no numbers; a new term is drafted by Strix
and confirmed by a person; entries are versioned and thumbs do not carry to a new version;
questions cover games already in Strix and say how many; imported games run in scoresheet mode;
Connect LiveBarn is described but not built.
