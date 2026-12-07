import type { Plan } from "@strix/contracts"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useApp } from "../app-context.ts"

export const questionsKeys = {
  recent: () => ["questions", "recent"] as const,
}

export const useAsk = () => {
  const { api } = useApp()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (text: string) => api.request((client) => client.questions.ask({ payload: { text } })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: questionsKeys.recent() })
    },
  })
}

export const useAnswer = () => {
  const { api } = useApp()
  return useMutation({
    mutationFn: (plan: Plan) => api.request((client) => client.questions.answer({ payload: { plan } })),
  })
}

export const useRecentQuestions = () => {
  const { api } = useApp()
  return useQuery({
    queryKey: questionsKeys.recent(),
    queryFn: () => api.request((client) => client.questions.recentQuestions()),
  })
}
