import type { SeasonGame, SeasonGamesPage } from "@strix/contracts"

const START_LENGTH = "YYYY-MM-DDTHH:mm".length

export const formatStart = (scheduledStart: string | null) =>
  scheduledStart === null ? "Date unknown" : scheduledStart.slice(0, START_LENGTH).replace("T", " ")

export const formatScore = ({ awayScore, homeScore }: SeasonGame) =>
  awayScore === null || homeScore === null ? null : `${awayScore} – ${homeScore}`

export const surfaceLabel = (game: SeasonGame, surfaces: SeasonGamesPage["surfaces"]) => {
  if (game.surfaceId !== null) return "Surface"
  return surfaces === "ok" ? "No surface" : "Surface unknown"
}
