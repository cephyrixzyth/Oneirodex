import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  fetchSavedFilters,
  filterHref,
  SAVED_FILTERS_CHANGED,
  type SavedFilter,
} from '../api/savedFilters'
import { RailIcon } from './railIcons'

/** The member's own menu entries: saved filters they chose to show here. Nothing until there is one. */
export function PinnedViews({
  folded,
  onToggle,
  onNavigate,
}: {
  folded: boolean
  onToggle: () => void
  onNavigate?: () => void
}) {
  const [rows, setRows] = useState<SavedFilter[]>([])
  const { pathname, search } = useLocation()

  useEffect(() => {
    const controller = new AbortController()
    const load = () =>
      fetchSavedFilters(controller.signal)
        .then((all) => setRows(all.filter((row) => row.pinned)))
        .catch(() => {
          // The rest of the menu works without them.
        })
    void load()
    window.addEventListener(SAVED_FILTERS_CHANGED, load)
    return () => {
      controller.abort()
      window.removeEventListener(SAVED_FILTERS_CHANGED, load)
    }
  }, [])

  if (!rows.length) return null
  const shown = pathname === '/library' ? new URLSearchParams(search).get('filter_tree') : null
  return (
    <ul className="od-rail__group od-rail__list">
      <li className="od-rail__group-label">
        <button
          type="button"
          className="od-rail__group-toggle"
          aria-expanded={!folded}
          onClick={onToggle}
        >
          <span className="od-rail__group-caret" aria-hidden="true" />
          <span>My views</span>
        </button>
      </li>
      {folded
        ? null
        : rows.map((row) => {
            const active = shown === JSON.stringify(row.tree)
            return (
              <li key={row.id}>
                <Link
                  to={filterHref(row.tree)}
                  className={active ? 'od-rail__link is-active' : 'od-rail__link'}
                  aria-current={active ? 'page' : undefined}
                  title={row.name}
                  onClick={onNavigate}
                >
                  <span className="od-rail__icon" aria-hidden="true">
                    <RailIcon name="collections" />
                  </span>
                  <span className="od-rail__label">{row.name}</span>
                </Link>
              </li>
            )
          })}
    </ul>
  )
}
