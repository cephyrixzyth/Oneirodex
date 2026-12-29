import type { FilterNode } from '../../api/savedFilters'

/** What the shelves show, and in what order: Sort and filter in the Guide. */

export type BpSort = '' | 'date_identified' | 'name' | 'rating' | 'first_release_date'
export type BpOnly = 'unplayed' | 'favorite' | 'browser' | 'coop' | 'lately'

export interface BpView {
  /** Empty: every shelf keeps its own order. */
  sort: BpSort
  only: BpOnly[]
  saved: { id: number; name: string; tree: FilterNode } | null
}

export const BP_SORTS: Array<{ id: BpSort; label: string }> = [
  { id: '', label: 'As each shelf comes' },
  { id: 'date_identified', label: 'Newest here first' },
  { id: 'name', label: 'A to Z' },
  { id: 'rating', label: 'Best rated first' },
  { id: 'first_release_date', label: 'Newest release first' },
]

export const BP_ONLY: Array<{ id: BpOnly; label: string; node: FilterNode }> = [
  { id: 'unplayed', label: 'Not played yet', node: { field: 'play_status', value: ['unplayed'] } },
  { id: 'favorite', label: 'My favorites', node: { field: 'favorite', value: true } },
  { id: 'browser', label: 'Plays in the browser', node: { field: 'plays_here', value: true } },
  { id: 'coop', label: 'Play together', node: { field: 'players', value: ['coop', 'split'] } },
  { id: 'lately', label: 'Added lately', node: { field: 'new_import', value: true } },
]

export const EVERYTHING: BpView = { sort: '', only: [], saved: null }

const KEY = 'od.big-picture.view'

/** Kept until the tab closes, so coming back from a game finds the same shelf. */
export function readBpView(): BpView {
  try {
    const kept = JSON.parse(window.sessionStorage.getItem(KEY) || 'null')
    if (!kept) return EVERYTHING
    return {
      sort: BP_SORTS.some((sort) => sort.id === kept.sort) ? kept.sort : '',
      only: BP_ONLY.map((entry) => entry.id).filter((id) => kept.only?.includes(id)),
      saved: kept.saved?.tree ? kept.saved : null,
    }
  } catch {
    return EVERYTHING
  }
}

export function saveBpView(view: BpView) {
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify(view))
  } catch {
    /* It lasts as long as the page. */
  }
}

export const isFiltered = (view: BpView) => view.only.length > 0 || view.saved !== null

/** The view as browse parameters; `own` is the shelf's own order. */
export function viewParams(view: BpView, own: 'date_identified' | 'name'): Record<string, string> {
  const sort = view.sort || own
  const nodes: FilterNode[] = BP_ONLY.filter((entry) => view.only.includes(entry.id)).map(
    (entry) => entry.node,
  )
  if (view.saved) nodes.push(view.saved.tree)
  return {
    sort_by: sort,
    sort_order: sort === 'name' ? 'asc' : 'desc',
    ...(nodes.length ? { filter_tree: JSON.stringify({ op: 'and', nodes }) } : {}),
  }
}

/** "Not played yet, Play together": what a filtered shelf is called. */
export function viewTitle(view: BpView): string {
  return [
    ...BP_ONLY.filter((entry) => view.only.includes(entry.id)).map((entry) => entry.label),
    ...(view.saved ? [view.saved.name] : []),
  ].join(', ')
}

export function nextSort(sort: BpSort): BpSort {
  const at = BP_SORTS.findIndex((entry) => entry.id === sort)
  return BP_SORTS[(at + 1) % BP_SORTS.length].id
}
