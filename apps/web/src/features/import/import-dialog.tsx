import type { Level } from "@strix/contracts"
import { type FormEvent, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { LevelField } from "../games/level-field.tsx"
import { useImportAction } from "./use-import-action.ts"

const JerseyField = ({ name, label }: { readonly name: string; readonly label: string }) => {
  const id = useId()
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} name={name} required autoComplete="off" />
    </div>
  )
}

export const ImportDialog = ({ gamesheetGameId }: { readonly gamesheetGameId: number }) => {
  const [level, setLevel] = useState<Level>("junior-pro")
  const { submit, pending, error } = useImportAction(gamesheetGameId)
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    submit(String(form.get("home")).trim(), String(form.get("away")).trim(), level)
  }
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>Import</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Import game</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="grid gap-4">
          <JerseyField name="home" label="Home jersey" />
          <JerseyField name="away" label="Away jersey" />
          <LevelField level={level} onChange={setLevel} />
          {error === undefined ? null : (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={pending} className="justify-self-start">
            {pending ? "Importing…" : "Import"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
