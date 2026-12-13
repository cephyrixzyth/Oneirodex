import { useId, useState, type ComponentProps } from 'react'
import { AdminPageActions } from './AdminPageActions'
import { mergeBoardLayout, type WidgetItem, type WidgetMinsFn } from './dashboardLayout'
import { readSavedBoard, saveBoardSnapshot } from './dashboardBoardHelpers'
import type { useBoardPrefs } from '../hooks/useBoardPrefs'
import { AddWidgetMenu } from './WidgetChrome'

export function BoardWidgetActions({
  onReset,
  ...menu
}: ComponentProps<typeof AddWidgetMenu> & {
  onReset: () => void
}) {
  return (
    <>
      <AddWidgetMenu {...menu} />
      <button type="button" className="od-cbtn" onClick={onReset}>
        Reset layout
      </button>
    </>
  )
}

export type BoardTemplate = { id: string; label: string; layout: () => WidgetItem[] }

export function BoardTemplates({
  templates,
  layout,
  prefs,
  storageKey,
  setLayout,
  defaultLayout,
  minsFn,
}: {
  templates: BoardTemplate[]
  layout: WidgetItem[]
  prefs: ReturnType<typeof useBoardPrefs>
  storageKey: string | null
  setLayout: (layout: WidgetItem[]) => void
  defaultLayout: () => WidgetItem[]
  minsFn: WidgetMinsFn
}) {
  const { pinned, hidden } = prefs
  const savedKey = storageKey ? `${storageKey}:saved` : ''
  const [saved, setSaved] = useState(() => readSavedBoard(savedKey))
  const [saveNotice, setSaveNotice] = useState('')
  function chooseLayout(id: string) {
    setSaveNotice('')
    if (id === 'saved' && saved && defaultLayout) {
      prefs.restore(saved.preferences)
      setLayout(mergeBoardLayout(saved.layout, defaultLayout(), minsFn))
      return
    }
    const template = templates?.find((option) => option.id === id)
    if (template) {
      prefs.reset()
      const next = template.layout()
      prefs.orderStack(next.map(({ id }) => id))
      setLayout(next)
    }
  }

  function saveCurrentLayout() {
    const snapshot = {
      layout,
      preferences: { pinned, hidden, stack: prefs.stack, collapsed: prefs.collapsed },
    }
    if (saveBoardSnapshot(savedKey, snapshot)) {
      setSaved(snapshot)
      setSaveNotice('Layout saved.')
    } else setSaveNotice('Unable to save the layout in this browser.')
  }

  return (
    <>
      <>
        <select
          aria-label="Layout template"
          className="od-select od-dash__template"
          value=""
          onChange={(event) => chooseLayout(event.target.value)}
        >
          <option value="">Layout templates</option>
          {templates.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
          {saved && <option value="saved">My saved layout</option>}
        </select>
        <button type="button" className="od-cbtn" onClick={saveCurrentLayout}>
          Save layout
        </button>
      </>
      {saveNotice && (
        <p className="od-admin-lede" role="status">
          {saveNotice}
        </p>
      )}
    </>
  )
}

export function BoardRefresh({
  asOf,
  onRefresh,
  refreshing,
  refreshDisabled,
  refreshAriaLabel,
  statusLabel,
}: {
  asOf: string | null
  onRefresh: () => void
  refreshing: boolean
  refreshDisabled: boolean
  refreshAriaLabel: string
  statusLabel: string
}) {
  const asOfId = useId()
  return (
    <AdminPageActions label={statusLabel} slot="trail">
      <span className="od-ops-refresh-wrap">
        <button
          type="button"
          className="od-ops-refresh-icon"
          aria-label={refreshing ? 'Refreshing' : refreshAriaLabel}
          aria-describedby={asOf ? asOfId : undefined}
          title={asOf ? `Updated ${new Date(asOf).toLocaleString()}` : 'Refresh'}
          onClick={onRefresh}
          disabled={refreshDisabled || refreshing}
        >
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5"
            />
          </svg>
        </button>
        {asOf ? (
          <span id={asOfId} className="od-ops-refresh-asof" role="tooltip">
            Updated {new Date(asOf).toLocaleString()}
          </span>
        ) : null}
      </span>
    </AdminPageActions>
  )
}

export function BoardReorderToggle({
  active,
  onToggle,
}: {
  active: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      className="od-cbtn od-dash__reorder"
      aria-pressed={active}
      onClick={onToggle}
    >
      {active ? 'Done reordering' : 'Reorder widgets'}
    </button>
  )
}

export function BoardReorderButtons({
  label,
  index,
  count,
  onMove,
}: {
  label: string
  index: number
  count: number
  onMove: (offset: number) => void
}) {
  return (
    <div className="od-dash__stack-actions">
      <button
        type="button"
        className="od-cbtn"
        disabled={index < 1}
        aria-label={`Move ${label} up`}
        onClick={() => onMove(-1)}
      >
        Move up
      </button>
      <button
        type="button"
        className="od-cbtn"
        disabled={index >= count - 1}
        aria-label={`Move ${label} down`}
        onClick={() => onMove(1)}
      >
        Move down
      </button>
    </div>
  )
}
