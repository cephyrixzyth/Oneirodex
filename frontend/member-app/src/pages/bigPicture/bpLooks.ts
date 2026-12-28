import type { BpAction } from './bpTypes'

/** The arrangements Big Picture can be drawn in. Colours still come from the theme. */
export type BpLook = 'shelves' | 'spotlight' | 'wheel' | 'wall'

export const BP_LOOKS: Array<{ id: BpLook; label: string }> = [
  { id: 'shelves', label: 'Shelves' },
  { id: 'spotlight', label: 'Spotlight' },
  { id: 'wheel', label: 'Wheel' },
  { id: 'wall', label: 'Cover wall' },
]

/** Kept per screen, not per account: a TV and a handheld want different looks. */
export const BP_LOOK_KEY = 'od.big-picture.look'

export function readBpLook(): BpLook {
  try {
    const saved = window.localStorage.getItem(BP_LOOK_KEY)
    return BP_LOOKS.find((look) => look.id === saved)?.id || 'shelves'
  } catch {
    return 'shelves'
  }
}

export function saveBpLook(look: BpLook) {
  try {
    window.localStorage.setItem(BP_LOOK_KEY, look)
  } catch {
    /* Private windows may refuse storage; the look still applies until the page closes. */
  }
}

export function nextBpLook(look: BpLook): BpLook {
  const at = BP_LOOKS.findIndex((entry) => entry.id === look)
  return BP_LOOKS[(at + 1) % BP_LOOKS.length].id
}

/** Shelves shows every row at once; the other looks give one row the whole screen. */
export function showsOneRow(look: BpLook) {
  return look !== 'shelves'
}

export type BpMove = { kind: 'col' | 'row'; to: number } | { kind: 'leave' }

/**
 * Where a direction leads from (rowIndex, col). A column past the end means
 * "more of this row, please"; the caller pages it in or stops there.
 */
export function steer(
  look: BpLook,
  action: BpAction,
  at: { rowIndex: number; col: number; length: number; columns: number; hasMore: boolean },
): BpMove | null {
  const { rowIndex, col, length, columns, hasMore } = at
  const rowUp: BpMove = rowIndex > 0 ? { kind: 'row', to: rowIndex - 1 } : { kind: 'leave' }
  const rowDown: BpMove = { kind: 'row', to: rowIndex + 1 }
  if (look === 'wheel') {
    if (action === 'up') return col > 0 ? { kind: 'col', to: col - 1 } : { kind: 'leave' }
    if (action === 'down') return { kind: 'col', to: col + 1 }
    if (action === 'left') return { kind: 'row', to: Math.max(0, rowIndex - 1) }
    if (action === 'right') return rowDown
    return null
  }
  if (action === 'left') return { kind: 'col', to: col - 1 }
  if (action === 'right') return { kind: 'col', to: col + 1 }
  if (action !== 'up' && action !== 'down') return null
  if (look === 'wall') {
    const line = Math.floor(col / columns)
    const lastLine = Math.floor(Math.max(0, length - 1) / columns)
    if (action === 'up') return line > 0 ? { kind: 'col', to: col - columns } : rowUp
    if (line < lastLine) return { kind: 'col', to: Math.min(length - 1, col + columns) }
    return hasMore ? { kind: 'col', to: length } : rowDown
  }
  return action === 'up' ? rowUp : rowDown
}

/** How many tiles share the first line, read from the page because CSS decides the wrap. */
export function countColumns(tile: (index: number) => HTMLElement | undefined, length: number) {
  const top = tile(0)?.offsetTop
  let count = 1
  while (count < length && tile(count)?.offsetTop === top) count += 1
  return count
}
