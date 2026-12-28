import type { BpRow } from './bpTypes'

/** The row names, for looks that show one row at a time. */
export function BpRowStrip({
  rows,
  current,
  onPick,
}: {
  rows: BpRow[]
  current: number
  onPick: (index: number) => void
}) {
  if (rows.length < 2) return null
  return (
    <nav className="od-bp__strip" aria-label="Rows">
      {rows.map((row, i) => (
        <button
          key={row.id}
          type="button"
          className={`od-bp__strip-item${i === current ? ' is-current' : ''}`}
          aria-current={i === current ? 'true' : undefined}
          tabIndex={-1}
          onClick={() => onPick(i)}
        >
          {row.title}
        </button>
      ))}
    </nav>
  )
}
