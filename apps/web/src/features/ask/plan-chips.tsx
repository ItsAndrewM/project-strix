import type { Plan } from "@strix/contracts"
import { useId } from "react"
import { Label } from "@/components/ui/label"
import type { Chip, ChipKey } from "./chips.ts"

interface PlanChipsProps {
  readonly chips: ReadonlyArray<Chip>
  readonly unsure: ReadonlyArray<string>
  readonly disabled: boolean
  readonly onChange: (key: ChipKey, plan: Plan) => void
}

interface ChipFieldProps {
  readonly chip: Chip
  readonly unsure: boolean
  readonly disabled: boolean
  readonly onChange: PlanChipsProps["onChange"]
}

const ChipField = ({ chip, unsure, disabled, onChange }: ChipFieldProps) => {
  const id = useId()
  const markId = `${id}-unsure`
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{chip.label}</Label>
      <select
        id={id}
        value={chip.value}
        disabled={disabled}
        aria-describedby={unsure ? markId : undefined}
        onChange={(event) => onChange(chip.key, chip.apply(event.target.value))}
        className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30"
      >
        {chip.choices.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      {unsure ? (
        <span id={markId} className="text-xs font-medium text-amber-600 dark:text-amber-400">
          Check this
        </span>
      ) : null}
    </div>
  )
}

export const PlanChips = ({ chips, unsure, disabled, onChange }: PlanChipsProps) => (
  <div className="flex flex-wrap items-start gap-3">
    {chips.map((chip) => (
      <ChipField
        key={chip.key}
        chip={chip}
        unsure={unsure.includes(chip.key)}
        disabled={disabled}
        onChange={onChange}
      />
    ))}
  </div>
)
