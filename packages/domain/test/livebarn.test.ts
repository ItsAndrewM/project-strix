import { describe, expect, it } from "vitest"
import { livebarnLink } from "../src/index.ts"

describe("livebarnLink", () => {
  it.each([
    { localStart: "2026-11-14T19:30:00", link: "https://livebarn.com/en/video/771/2026-11-14/19:30" },
    { localStart: "not a date", link: null },
  ])("turns $localStart into $link", ({ localStart, link }) => {
    expect(livebarnLink("771", localStart)).toBe(link)
  })
})
