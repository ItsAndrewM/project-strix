import { type FormEvent, useId } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

const MAX_QUESTION = 300

interface AskFormProps {
  readonly text: string
  readonly pending: boolean
  readonly onText: (text: string) => void
  readonly onSubmit: (text: string) => void
}

export const AskForm = ({ text, pending, onText, onSubmit }: AskFormProps) => {
  const id = useId()
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    onSubmit(text)
  }
  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
      <div className="grid min-w-64 flex-1 gap-1.5">
        <Label htmlFor={id}>Question</Label>
        <Input
          id={id}
          autoComplete="off"
          maxLength={MAX_QUESTION}
          value={text}
          onChange={(event) => onText(event.target.value)}
        />
      </div>
      <Button type="submit" disabled={pending}>
        Ask
      </Button>
    </form>
  )
}
