import { Schema } from "effect"

export interface IndexedEvent {
  readonly gameId: string
  readonly kind: "goal" | "penalty"
  readonly key: string
  readonly team: "home" | "away"
  readonly period: number
  readonly clock: string
  readonly playerId: number | null
  readonly assistIds: ReadonlyArray<number>
  readonly onIceFor: ReadonlyArray<number>
  readonly onIceAgainst: ReadonlyArray<number>
  readonly powerPlay: boolean
  readonly shortHanded: boolean
  readonly emptyNet: boolean
  readonly label: string | null
  readonly minutes: number | null
  readonly videoMs: number | null
  readonly precisionMs: number | null
  readonly clipIndex: number | null
  readonly placed: string
}

export interface IndexedPlayer {
  readonly gameId: string
  readonly team: "home" | "away"
  readonly teamTitle: string
  readonly playerId: number
  readonly number: number | null
  readonly name: string
}

interface EventRow {
  game_id: string
  key: string
  kind: "goal" | "penalty"
  team: "home" | "away"
  period: number
  clock: string
  player_id: number | null
  assist_ids: string
  on_ice_for: string
  on_ice_against: string
  power_play: number
  short_handed: number
  empty_net: number
  label: string | null
  minutes: number | null
  video_ms: number | null
  precision_ms: number | null
  clip_index: number | null
  placed: string
}

interface PlayerRow {
  game_id: string
  team: "home" | "away"
  team_title: string
  player_id: number
  number: number | null
  name: string
}

const IdsJson = Schema.fromJsonString(Schema.Array(Schema.Int))
const encodeIds = Schema.encodeSync(IdsJson)
const decodeIds = Schema.decodeUnknownSync(IdsJson)

const insertEvent = (db: D1Database, event: IndexedEvent): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO sheet_events (game_id, key, kind, team, period, clock, player_id, assist_ids, on_ice_for,
        on_ice_against, power_play, short_handed, empty_net, label, minutes, video_ms, precision_ms, clip_index, placed)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      event.gameId,
      event.key,
      event.kind,
      event.team,
      event.period,
      event.clock,
      event.playerId,
      encodeIds(event.assistIds),
      encodeIds(event.onIceFor),
      encodeIds(event.onIceAgainst),
      event.powerPlay ? 1 : 0,
      event.shortHanded ? 1 : 0,
      event.emptyNet ? 1 : 0,
      event.label,
      event.minutes,
      event.videoMs,
      event.precisionMs,
      event.clipIndex,
      event.placed,
    )

const insertPlayer = (db: D1Database, player: IndexedPlayer): D1PreparedStatement =>
  db
    .prepare("INSERT INTO sheet_players (game_id, team, team_title, player_id, number, name) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(player.gameId, player.team, player.teamTitle, player.playerId, player.number, player.name)

export const replaceSheet = async (
  db: D1Database,
  gameId: string,
  events: ReadonlyArray<IndexedEvent>,
  players: ReadonlyArray<IndexedPlayer>,
): Promise<void> => {
  await db.batch([
    db.prepare("DELETE FROM sheet_events WHERE game_id = ?").bind(gameId),
    db.prepare("DELETE FROM sheet_players WHERE game_id = ?").bind(gameId),
    ...events.map((event) => insertEvent(db, event)),
    ...players.map((player) => insertPlayer(db, player)),
  ])
}

export const readSheets = async (
  db: D1Database,
): Promise<{ readonly events: ReadonlyArray<IndexedEvent>; readonly players: ReadonlyArray<IndexedPlayer> }> => {
  const events = await db.prepare("SELECT * FROM sheet_events ORDER BY game_id, key").all<EventRow>()
  const players = await db.prepare("SELECT * FROM sheet_players ORDER BY game_id, player_id").all<PlayerRow>()
  return {
    events: events.results.map((row) => ({
      gameId: row.game_id,
      kind: row.kind,
      key: row.key,
      team: row.team,
      period: row.period,
      clock: row.clock,
      playerId: row.player_id,
      assistIds: decodeIds(row.assist_ids),
      onIceFor: decodeIds(row.on_ice_for),
      onIceAgainst: decodeIds(row.on_ice_against),
      powerPlay: row.power_play === 1,
      shortHanded: row.short_handed === 1,
      emptyNet: row.empty_net === 1,
      label: row.label,
      minutes: row.minutes,
      videoMs: row.video_ms,
      precisionMs: row.precision_ms,
      clipIndex: row.clip_index,
      placed: row.placed,
    })),
    players: players.results.map((row) => ({
      gameId: row.game_id,
      team: row.team,
      teamTitle: row.team_title,
      playerId: row.player_id,
      number: row.number,
      name: row.name,
    })),
  }
}
