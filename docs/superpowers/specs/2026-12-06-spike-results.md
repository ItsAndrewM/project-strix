# Spike results: one real LiveBarn game

Date: 2026-12-06. Run by Claude, not by hand: the game was picked from GameSheet data, the
video pulled from LiveBarn staging with the paid test account, and Clef-omni called over REST on
the Strix Cloudflare account. One game, one rink, one feed. Treat every number as a first reading.

## The game

GameSheet game 3073879, season 15566 (adult rec league), Glove Handles at Dozers, 2026-12-05,
18:41 to 19:43 local. Final 18 to 6, 24 goals, all with a scorer number. LiveBarn surface 71
(The Rinks at Summit Centre, East Rink), AUTO feed, three 30-minute slots at 1080p.

## What was found

| Question | Answer |
|---|---|
| Does the video carry scoreboard or game data? | **Yes, both, in the stream and in the downloaded MP4.** A data track carries a JPEG snapshot of the rink's physical scoreboard about once a second, and every 2.5 s a frame with a wall-clock timestamp and the live GameSheet game: game id, score by period, every goal with scorer and assist numbers, period clock, and the time it was entered. |
| Does GameSheet's clock count down? | **Yes.** The first goal's `clockTime` 13:57 is what the board shows, counting down from 15:00. |
| Can scoresheet goals be placed on the video without a model? | **Yes.** Frame timestamps map video time to wall-clock time to within 0.1 s, so each goal's entry time is a video time: all 24 of 24 placed. The entry trails the real goal: median 16 s after the board's score changes, from 6 s up to 2 minutes. A crude detector on the board snapshots (score digits change, clock stops) found the real moment for 18 of 24 to within a few seconds. |
| Can Clef spot a goal on this video? | **No.** On 20-second windows that contain the goal, the goal question scored 7 to 40 (mean 28). Ordinary play scored 9 to 38 (mean 22). At a bar of 40 it finds 1 of 18. |
| Can Clef tell which team scored? | **No.** 10 of 18 right with confidence 0 to 7: a coin flip. |
| Can Clef read the scorer's number from video? | **No.** "Cannot tell" on 18 of 18, at 720p and at 1080p. The token count is the same at both sizes, so the model shrinks video to a fixed size and more pixels do not help. |
| Can Clef read a number from a still frame? | **Yes, when the player is near the camera, and it does not make numbers up.** Twelve 1080p stills around each goal: zero reads of six numbers nobody wears, in 1,260 checks. The scorer's number was seen for 7 of 18 goals (6 of 13 in cream jerseys, 1 of 5 in dark). Most stills (160 of 210) had no readable number at all. |
| Does zooming help? | **Yes.** Cutting each still into four overlapping tiles recovered 3 more scorers (10 of 18 in all) and several assists, still with zero false reads in 3,168 more checks. |
| Can Clef tell live play from a stoppage? | **Roughly.** Live play: 90 to 94. Intermissions: clearly not live (7 to 16) but mislabelled as warmup. Warmup itself was called live (69). |

Cost of everything above: about 2.3 million input tokens, roughly 35 cents.

## What this changes

1. **Lining video up with the scoresheet does not need the model where the stream has this
   data.** The design's "score frames" source is real and richer than assumed: it is the GameSheet
   game itself with wall-clock times, plus a readable scoreboard. Placement from model anchors
   (what the first plan built) becomes the fallback for video without it. Reading the board's clock
   from the snapshots would give the exact second and is a small, ordinary image problem.
2. **Spotting plays on LiveBarn video with Clef is not proven and looks unlikely as designed.** If
   it cannot see a goal, with the net, a stoppage and a reset, it is hard to expect a net-front
   clear. This was not tested directly (no labelled plays) and should be before anything is built
   on the "spot" step. Zoomed crops of the play, or a different model, are the things to try.
3. **Identifying a player should run on still frames, tiled, not on video.** Expect it to be
   right when it answers and silent more often than not. That fits "couldn't identify" in the
   design, but the count for "#76" will be a floor, not a total.
4. **Scoresheet questions are the strong part.** "Show me every goal #61 scored" can be answered
   exactly, with the right clip, today's data only.

## Not measured

- Net-front clears and body checks: nobody labelled any.
- How many scoresheet events pass 1 would have found in order (the deployed pipeline was not run).
- The PANO feed. Only AUTO was pulled.
- Other rinks. Whether every LiveBarn surface has a scoreboard camera, and whether every
  GameSheet game is carried in its stream, is unknown; this rink and game had both.
- Youth footage, and how often the scorer is readable to a person in the same stills (the
  ceiling for the 10 of 18).

## Caveats on method

- Goal windows were 20 seconds, not the design's 10, because the goal moment was only known to a
  few seconds.
- "Zero false reads" is measured on numbers that are on neither roster. Reads of real roster
  numbers other than the scorer and assists could not be checked.
- LiveBarn staging served production recordings. The stream was read directly with ffmpeg from
  the player's playlist; the playlist addresses expire after about 30 minutes.
