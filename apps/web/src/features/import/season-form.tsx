import { type FormEvent, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

const digitsOnly = (text: string) => text.replaceAll(/\D/gu, "")

export const SeasonForm = ({ onSubmit }: { readonly onSubmit: (seasonId: number) => void }) => {
  const id = useId()
  const [text, setText] = useState("")
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (text !== "") onSubmit(Number(text))
  }
  return (
    <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor={id}>Season id</Label>
        <Input
          id={id}
          inputMode="numeric"
          autoComplete="off"
          value={text}
          onChange={(event) => setText(digitsOnly(event.target.value))}
        />
      </div>
      <Button type="submit" disabled={text === ""}>
        Show games
      </Button>
    </form>
  )
}
