import type { WidgetItem } from './dashboardLayout'
import type { BoardPreferences } from '../hooks/useBoardPrefs'

interface SavedBoard {
  layout: WidgetItem[]
  preferences: BoardPreferences
}

export function readSavedBoard(key: string): SavedBoard | null {
  if (!key) return null
  try {
    const value = JSON.parse(window.localStorage.getItem(key) ?? 'null')
    if (
      !Array.isArray(value?.layout) ||
      !value.layout.every((item: WidgetItem) => typeof item?.id === 'string')
    )
      return null
    if (
      !['pinned', 'hidden', 'stack', 'collapsed'].every(
        (field) =>
          Array.isArray(value.preferences?.[field]) &&
          value.preferences[field].every((id: unknown) => typeof id === 'string'),
      )
    )
      return null
    return value
  } catch {
    return null
  }
}

export function saveBoardSnapshot(key: string, snapshot: SavedBoard): boolean {
  if (!key) return false
  try {
    window.localStorage.setItem(key, JSON.stringify(snapshot))
    return true
  } catch {
    return false
  }
}

export interface DragState {
  mode: 'move' | 'resize'
  id: string
  pointerId: number
  originX: number
  originY: number
  boardTop: number
  /** Resize axis: edge handles lock one axis, the corner moves both. */
  axis?: 'x' | 'y' | 'both'
  start: WidgetItem
  colPitch: number
  rowPitch: number
}

export function prettyId(id: string) {
  const text = id.replace(/^m-/, '').replace(/[-_]+/g, ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Grid steps for a resize drag, honouring the handle's axis. */
export function resizeDims(drag: DragState, x: number, y: number) {
  const axis = drag.axis ?? 'both'
  const w =
    axis === 'y' ? drag.start.w : drag.start.w + Math.round((x - drag.originX) / drag.colPitch)
  const h =
    axis === 'x' ? drag.start.h : drag.start.h + Math.round((y - drag.originY) / drag.rowPitch)
  return { w, h }
}

/**
 * Cards that share a row and a height grow together, so one taller metric
 * (Build) lifts its whole row instead of shoving neighbours out of line.
 * Updates `needs` (widget id -> rows wanted) in place.
 */
export function alignRowNeeds(
  layout: ReadonlyArray<{ id: string; y: number; h: number }>,
  needs: Map<string, number>,
) {
  const rowOf = (id: string) => {
    const item = layout.find((entry) => entry.id === id)
    return item ? `${item.y}:${item.h}` : null
  }
  const rowNeed = new Map<string, number>()
  for (const [id, need] of needs) {
    const key = rowOf(id)
    if (key) rowNeed.set(key, Math.max(rowNeed.get(key) ?? 0, need))
  }
  for (const id of needs.keys()) {
    const key = rowOf(id)
    if (key) needs.set(id, rowNeed.get(key) ?? needs.get(id)!)
  }
}
