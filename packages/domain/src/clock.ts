export const clockSeconds = (clock: string): number => {
  const [minutes = "0", seconds = "0"] = clock.split(":")
  return Number.parseInt(minutes, 10) * 60 + Number.parseInt(seconds, 10)
}

export const elapsedInPeriodSec = (clockSec: number, periodMinutes: number): number => periodMinutes * 60 - clockSec
