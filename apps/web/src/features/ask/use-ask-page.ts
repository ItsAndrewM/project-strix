import type { Answer, AskedQuestion, Plan } from "@strix/contracts"
import { useState } from "react"
import { useAnswer, useAsk } from "@/api/questions.ts"
import type { ChipKey } from "./chips.ts"
import { useRowPlayer } from "./use-row-player.ts"

interface Shown {
  readonly answer: Answer
  readonly unsure: ReadonlyArray<string>
}

interface Failure {
  readonly error: Error
  readonly retry: () => void
}

export const useAskPage = () => {
  const [text, setText] = useState("")
  const [shown, setShown] = useState<Shown | null>(null)
  const [failure, setFailure] = useState<Failure | null>(null)
  const ask = useAsk()
  const answer = useAnswer()
  const player = useRowPlayer()

  const show = (next: Shown) => {
    setShown(next)
    player.stop()
  }

  const submit = (question: string) => {
    const trimmed = question.trim()
    if (trimmed === "") return
    setFailure(null)
    ask.mutate(trimmed, {
      onSuccess: (next) => show({ answer: next, unsure: next.unsure }),
      onError: (error) => setFailure({ error, retry: () => submit(question) }),
    })
  }

  const edit = (key: ChipKey, plan: Plan) => {
    setFailure(null)
    answer.mutate(plan, {
      onSuccess: (next) => show({ answer: next, unsure: (shown?.unsure ?? []).filter((chip) => chip !== key) }),
      onError: (error) => setFailure({ error, retry: () => edit(key, plan) }),
    })
  }

  const askAgain = (question: AskedQuestion) => {
    setText(question.text)
    submit(question.text)
  }

  return { text, setText, shown, failure, pending: ask.isPending || answer.isPending, submit, edit, askAgain, player }
}
