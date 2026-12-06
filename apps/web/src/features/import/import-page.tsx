import { useState } from "react"
import { SeasonForm } from "./season-form.tsx"
import { SeasonGames } from "./season-games.tsx"

export const ImportPage = () => {
  const [seasonId, setSeasonId] = useState<number | null>(null)
  return (
    <section aria-labelledby="import-heading" className="grid gap-4">
      <h1 id="import-heading" className="text-2xl font-semibold tracking-tight">
        Import
      </h1>
      <SeasonForm onSubmit={setSeasonId} />
      {seasonId === null ? null : <SeasonGames seasonId={seasonId} />}
    </section>
  )
}
