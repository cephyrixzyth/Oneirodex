import type { BoardPreferences } from './useBoardPrefs.js'
import type { WidgetItem } from './panelLayout.js'

/** One arrangement of a board, as it is stored, exported and imported. */
export interface BoardSnapshot {
  layout: WidgetItem[]
  preferences: BoardPreferences
  quiet?: boolean
}
export interface NamedLayout extends BoardSnapshot {
  name: string
}

export const LAYOUT_NAME_MAX = 60
const LAYOUTS_MAX = 50
const FILE_KIND = 'oneirodex-board-layouts'
/** The single unnamed layout older versions saved. */
const LEGACY_NAME = 'My saved layout'

type Fields = Record<string, unknown>
/** The fields of an untrusted value; none when it is not an object. */
const fieldsOf = (value: unknown): Fields =>
  typeof value === 'object' && value !== null ? (value as Fields) : {}

const isIdList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((id) => typeof id === 'string')

/** A clean copy holding only the known fields, or null when it is not a layout. */
function readSnapshot(value: unknown): BoardSnapshot | null {
  const { layout, preferences, quiet } = fieldsOf(value)
  if (!Array.isArray(layout)) return null
  const items: WidgetItem[] = []
  for (const entry of layout) {
    const { id, x, y, w, h } = fieldsOf(entry)
    if (typeof id !== 'string') return null
    items.push({
      id,
      x: Number(x) || 0,
      y: Number(y) || 0,
      w: Number(w) || 0,
      h: Number(h) || 0,
    })
  }
  const { pinned, hidden, stack, collapsed } = fieldsOf(preferences)
  if (!isIdList(pinned) || !isIdList(hidden) || !isIdList(stack) || !isIdList(collapsed))
    return null
  return {
    layout: items,
    preferences: { pinned, hidden, stack, collapsed },
    quiet: quiet === true,
  }
}

function readNamed(value: unknown): NamedLayout | null {
  const given = fieldsOf(value).name
  const name = typeof given === 'string' ? given.trim().slice(0, LAYOUT_NAME_MAX) : ''
  const snapshot = name ? readSnapshot(value) : null
  return snapshot ? { name, ...snapshot } : null
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

export function readLayouts(boardKey: string): NamedLayout[] {
  try {
    const stored = window.localStorage.getItem(`${boardKey}:layouts`)
    if (stored) {
      const list: unknown = JSON.parse(stored)
      return Array.isArray(list) ? list.map(readNamed).filter((item) => item !== null) : []
    }
    const legacy = readSnapshot(
      JSON.parse(window.localStorage.getItem(`${boardKey}:saved`) ?? 'null'),
    )
    return legacy ? [{ name: LEGACY_NAME, ...legacy }] : []
  } catch {
    return []
  }
}

/** False when the browser refused to store them. */
export function writeLayouts(boardKey: string, layouts: NamedLayout[]): boolean {
  try {
    window.localStorage.setItem(`${boardKey}:layouts`, JSON.stringify(layouts))
    return true
  } catch {
    return false
  }
}

/** Add a layout, replacing the one with the same name. */
export function putLayout(layouts: NamedLayout[], next: NamedLayout): NamedLayout[] {
  const at = layouts.findIndex((item) => sameName(item.name, next.name))
  return at < 0 ? [...layouts, next] : layouts.map((item, index) => (index === at ? next : item))
}

export function exportLayouts(boardId: string, layouts: NamedLayout[]): string {
  return JSON.stringify({ kind: FILE_KIND, version: 1, board: boardId, layouts }, null, 2)
}

/**
 * Read an exported file and add its layouts to the ones already here. Nothing
 * saved is overwritten: a name that is taken gets a number. Throws a sentence
 * fit to show when the file is not usable on this board.
 */
export function importLayouts(
  boardId: string,
  text: string,
  existing: NamedLayout[],
): { layouts: NamedLayout[]; added: number } {
  let file: Fields
  try {
    file = fieldsOf(JSON.parse(text))
  } catch {
    throw new Error('That file is not a layout export.')
  }
  if (file.kind !== FILE_KIND || !Array.isArray(file.layouts))
    throw new Error('That file is not a layout export.')
  if (file.version !== 1) throw new Error('That file comes from a newer version of Oneirodex.')
  if (file.board !== boardId) throw new Error('Those layouts belong to a different page.')
  const incoming = file.layouts.map(readNamed).filter((item) => item !== null)
  if (!incoming.length) throw new Error('That file has no layouts in it.')
  if (existing.length + incoming.length > LAYOUTS_MAX)
    throw new Error(`A page can keep ${LAYOUTS_MAX} layouts. Delete some first.`)

  let layouts = existing
  for (const item of incoming) {
    let name = item.name
    for (let n = 2; layouts.some((other) => sameName(other.name, name)); n += 1) {
      const suffix = ` (${n})`
      name = item.name.slice(0, LAYOUT_NAME_MAX - suffix.length) + suffix
    }
    layouts = [...layouts, { ...item, name }]
  }
  return { layouts, added: incoming.length }
}
