import { COLOR_BY_NAME, type ColorName } from '../cube/colors'
import { CENTER_INDICES, FACE_NAMES, FACES, type Face } from '../cube/model'

// Position of each face in a 4x3 cross layout (column, row) in face units.
const LAYOUT: Record<Face, [number, number]> = { U: [1, 0], L: [0, 1], F: [1, 1], R: [2, 1], B: [3, 1], D: [1, 2] }

interface Props {
  stickers: readonly (ColorName | null)[]
  onSelect?: (index: number) => void
  /** Indices to flag as uncertain (dashed ring). */
  uncertain?: readonly boolean[]
  centresLocked?: boolean
  label?: string
}

export function CubeNet({ stickers, onSelect, uncertain, centresLocked, label = 'Cube net' }: Props) {
  const cell = 'size-6 sm:size-8 text-[10px]'
  return (
    <div role="group" aria-label={label} className="grid w-fit grid-cols-4 gap-0.5 sm:gap-1.5">
      {FACES.map((face, f) => (
        <div
          key={face}
          className="grid grid-cols-3 gap-0.5 rounded-md bg-zinc-900 p-0.5 dark:bg-black"
          style={{ gridColumn: LAYOUT[face][0] + 1, gridRow: LAYOUT[face][1] + 1 }}
        >
          {Array.from({ length: 9 }, (_, i) => {
            const index = f * 9 + i
            const color = stickers[index]
            const info = color ? COLOR_BY_NAME[color] : null
            const isCentre = (CENTER_INDICES as readonly number[]).includes(index)
            const locked = isCentre && centresLocked
            const flagged = uncertain?.[index]
            const name = `${FACE_NAMES[face]} face, row ${Math.floor(i / 3) + 1} column ${(i % 3) + 1}${isCentre ? ' (centre)' : ''}: ${info ? info.label : 'unknown'}${flagged ? ', uncertain' : ''}`
            const content = (
              <span className="pointer-events-none font-semibold" aria-hidden>
                {isCentre ? face : info?.short ?? '?'}
              </span>
            )
            const cls = `${cell} grid place-items-center rounded-[3px] leading-none ${
              info ? (info.name === 'white' || info.name === 'yellow' ? 'text-zinc-800' : 'text-white/90') : 'text-zinc-400'
            } ${flagged ? 'ring-2 ring-offset-1 ring-fuchsia-500 ring-offset-zinc-900' : ''}`
            const style = info
              ? { background: info.hex }
              : { background: 'repeating-linear-gradient(45deg,#3f3f46 0 4px,#27272a 4px 8px)' }
            return onSelect ? (
              <button
                key={i}
                type="button"
                aria-label={name}
                title={locked ? 'Centre colours are locked' : name}
                disabled={locked}
                onClick={() => onSelect(index)}
                className={`${cls} transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-400 disabled:cursor-not-allowed`}
                style={style}
              >
                {content}
              </button>
            ) : (
              <div key={i} role="img" aria-label={name} className={cls} style={style}>{content}</div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
