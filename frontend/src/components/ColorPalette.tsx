import { COLORS, type ColorName } from '../cube/colors'

interface Props {
  value: ColorName | null
  onChange: (c: ColorName | null) => void
}

export function ColorPalette({ value, onChange }: Props) {
  const options: { name: ColorName | null; label: string; short: string; hex?: string }[] = [
    ...COLORS,
    { name: null, label: 'Unknown (erase)', short: '?' },
  ]
  return (
    <div role="radiogroup" aria-label="Paint colour" className="flex flex-wrap gap-2">
      {options.map((o) => {
        const selected = value === o.name
        return (
          <button
            key={o.label}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(o.name)}
            className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm transition ${
              selected
                ? 'border-sky-500 bg-sky-50 font-medium text-sky-900 dark:bg-sky-950 dark:text-sky-100'
                : 'border-zinc-200 hover:border-zinc-400 dark:border-zinc-700 dark:hover:border-zinc-500'
            }`}
          >
            <span
              aria-hidden
              className="grid size-5 place-items-center rounded border border-black/20 text-[10px] font-bold text-zinc-800"
              style={{ background: o.hex ?? 'repeating-linear-gradient(45deg,#a1a1aa 0 3px,#e4e4e7 3px 6px)' }}
            >
              {o.short}
            </span>
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
