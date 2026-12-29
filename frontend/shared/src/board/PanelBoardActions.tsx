import { useId, type ComponentProps, type ComponentType, type ReactNode } from 'react'
import { ActionMenu } from '../ActionMenu.js'
import { AddWidgetMenu } from './PanelChrome.js'

/** Where a board's page-level controls go: the admin top bar, or in place. */
export type BoardActionsHost = ComponentType<{
  children?: ReactNode
  label?: string
  slot?: 'page' | 'trail'
}>

export function InlineBoardActions({ children, label }: { children?: ReactNode; label?: string }) {
  return (
    <div className="od-dash__actions" role="group" aria-label={label}>
      {children}
    </div>
  )
}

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

/** The same controls behind one button, for a page whose bar is already full. */
export function BoardMenu({
  noun,
  hidden,
  labelFor,
  onAdd,
  onLayouts,
  onReset,
  reordering,
  onReorder,
}: {
  noun: string
  hidden: string[]
  labelFor: (id: string) => string
  onAdd: (id: string) => void
  onLayouts: () => void
  onReset: () => void
  reordering: boolean
  onReorder: () => void
}) {
  return (
    <ActionMenu
      label={`Arrange ${noun}s`}
      triggerClassName="od-cbtn"
      placement="bottom-end"
      sections={[
        [
          { key: 'layouts', label: 'Layouts…', icon: 'widget', onSelect: onLayouts },
          {
            key: 'reorder',
            label: reordering ? 'Done reordering' : `Reorder ${noun}s`,
            icon: 'move',
            onSelect: onReorder,
          },
          { key: 'reset', label: 'Reset layout', icon: 'refresh', onSelect: onReset },
        ],
        hidden.map((id) => ({
          key: `show-${id}`,
          label: `Show ${labelFor(id)}`,
          icon: 'show' as const,
          onSelect: () => onAdd(id),
        })),
      ]}
    >
      Arrange
    </ActionMenu>
  )
}

export function BoardRefresh({
  Host,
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
  Host: BoardActionsHost
}) {
  const asOfId = useId()
  return (
    <Host label={statusLabel} slot="trail">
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
    </Host>
  )
}

export function BoardReorderToggle({
  noun,
  active,
  onToggle,
}: {
  noun: string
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
      {active ? 'Done reordering' : `Reorder ${noun}s`}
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
