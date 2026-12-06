import { type Level, NotFound } from "@strix/contracts"
import { useNavigate } from "@tanstack/react-router"
import { useImportGame } from "@/api/seasons.ts"
import { describeError } from "@/lib/describe-error.ts"

const describeImportError = (error: Error) =>
  error instanceof NotFound ? "GameSheet has no finished game with that id." : describeError(error)

export const useImportAction = (gamesheetGameId: number) => {
  const navigate = useNavigate()
  const importGame = useImportGame()
  const submit = (homeJersey: string, awayJersey: string, level: Level) => {
    if (homeJersey === "" || awayJersey === "") return
    importGame.mutate(
      { gamesheetGameId, homeJersey, awayJersey, level },
      { onSuccess: (game) => void navigate({ to: "/games/$gameId", params: { gameId: game.id } }) },
    )
  }
  const error = importGame.error === null ? undefined : describeImportError(importGame.error)
  return { submit, pending: importGame.isPending, error }
}
