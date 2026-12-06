import type { NewImport } from "@strix/contracts"
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { useApp } from "../app-context.ts"
import { useCacheGame } from "./games.ts"

const FIRST_OFFSET = 0

export const seasonsKeys = {
  all: () => ["seasons"] as const,
  games: (seasonId: number | null) => ["seasons", seasonId, "games"] as const,
}

export const useSeasonGames = (seasonId: number | null) => {
  const { api } = useApp()
  return useInfiniteQuery({
    queryKey: seasonsKeys.games(seasonId),
    enabled: seasonId !== null,
    initialPageParam: FIRST_OFFSET,
    queryFn: ({ pageParam }) =>
      api.request((client) =>
        client.seasons.listSeasonGames({ params: { seasonId: String(seasonId) }, query: { offset: pageParam } }),
      ),
    getNextPageParam: (page) => page.nextOffset ?? undefined,
  })
}

export const useImportGame = () => {
  const { api } = useApp()
  const queryClient = useQueryClient()
  const cacheGame = useCacheGame()
  return useMutation({
    mutationFn: (payload: NewImport) => api.request((client) => client.seasons.importGame({ payload })),
    onSuccess: (game) => {
      void queryClient.invalidateQueries({ queryKey: seasonsKeys.all() })
      return cacheGame(game)
    },
  })
}
