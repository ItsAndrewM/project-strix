const LOCAL_START = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/

export const livebarnLink = (surfaceId: string, localStart: string): string | null => {
  const match = LOCAL_START.exec(localStart)
  return match === null ? null : `https://livebarn.com/en/video/${surfaceId}/${match[1]}/${match[2]}`
}
