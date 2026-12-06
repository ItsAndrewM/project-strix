import { useId } from "react"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

interface VideoUrlsFieldProps {
  readonly error: string | undefined
}

export const VideoUrlsField = ({ error }: VideoUrlsFieldProps) => {
  const id = useId()
  const helpId = `${id}-help`
  const errorId = `${id}-error`
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>Video URLs</Label>
      <Textarea
        id={id}
        name="urls"
        rows={2}
        placeholder="https://example.com/game.mp4"
        aria-invalid={error !== undefined}
        aria-describedby={error === undefined ? helpId : `${helpId} ${errorId}`}
      />
      <p id={helpId} className="text-xs text-muted-foreground">
        One per line, in order.
      </p>
      {error === undefined ? null : (
        <p id={errorId} role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
