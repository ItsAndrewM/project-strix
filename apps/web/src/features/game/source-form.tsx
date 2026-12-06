import type { FormEvent } from "react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { parseVideoUrls, type VideoUrls } from "../games/new-game.ts"
import { VideoUrlsField } from "../games/video-urls-field.tsx"

interface SourceFormProps {
  readonly onSubmit: (urls: VideoUrls) => void
  readonly pending: boolean
  readonly error?: string | undefined
}

const BAD_URL = "Enter an http or https URL"

export const SourceForm = ({ onSubmit, pending, error }: SourceFormProps) => {
  const [invalid, setInvalid] = useState(false)
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const urls = parseVideoUrls(String(new FormData(event.currentTarget).get("urls") ?? ""))
    setInvalid(urls === null)
    if (urls !== null) onSubmit(urls)
  }
  return (
    <form noValidate onSubmit={handleSubmit} className="grid justify-items-start gap-3 pt-3">
      <VideoUrlsField error={invalid ? BAD_URL : error} />
      <Button type="submit" disabled={pending}>
        {pending ? "Reading…" : "Use this video"}
      </Button>
    </form>
  )
}
