import type { KeyboardEvent, PointerEvent, ReactNode } from 'react'
import { PanelChrome } from './PanelChrome.js'
import { PanelHandles } from './PanelHandles.js'
import { BoardReorderButtons } from './PanelBoardActions.js'
import type { SizePreset, WidgetItem } from './panelLayout.js'
import { fitsContent } from './useBoardFit.js'

/** One panel on a board: what the page put in it, and the controls round it. */
export function BoardPanel({
  item,
  label,
  noun,
  children,
  pinned,
  lockable,
  collapsed,
  dragging,
  stacked,
  contentSized,
  cards,
  reorder,
  onMove,
  onGrab,
  onKeyDown,
  ...chrome
}: {
  item: WidgetItem
  label: string
  noun: string
  children: ReactNode
  pinned: boolean
  lockable: boolean
  collapsed: boolean
  dragging: boolean
  stacked: boolean
  contentSized: boolean
  cards: boolean
  /** Its place among the panels it can move past, while reordering is on. */
  reorder: { index: number; count: number } | null
  onMove: (offset: number) => void
  onGrab: (event: PointerEvent<HTMLButtonElement>, axis?: 'x' | 'y' | 'both') => void
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
  onOpenWindow: () => void
  onToggleCollapse: () => void
  onTogglePin: () => void
  onPreset: (preset: SizePreset) => void
  onHide: () => void
}) {
  const flows = stacked || contentSized
  return (
    <div
      className={`od-dash__item${dragging ? ' is-dragging' : ''}${pinned ? ' is-pinned' : ''}${collapsed ? ' is-collapsed' : ''}`}
      style={{
        gridColumn: stacked
          ? '1 / -1'
          : contentSized
            ? `span ${item.w}`
            : `${item.x + 1} / span ${item.w}`,
        gridRow: flows ? 'auto' : `${item.y + 1} / span ${collapsed ? 1 : item.h}`,
      }}
      data-widget={item.id}
      data-card={cards || undefined}
      data-fit={!contentSized && fitsContent(item.id) ? 'true' : undefined}
      role="group"
      aria-label={`${label}${pinned ? ' (pinned)' : ''} ${noun}`}
      onKeyDown={onKeyDown}
    >
      {collapsed && <span className="od-dash__collapsed-label">{label}</span>}
      <div className="od-dash__body" hidden={collapsed}>
        {children}
      </div>
      {reorder ? <BoardReorderButtons label={label} {...reorder} onMove={onMove} /> : null}
      <PanelChrome {...{ noun, label, pinned, lockable, collapsed }} {...chrome} />
      {pinned || collapsed ? null : (
        <PanelHandles {...{ label, noun, contentSized, onGrab, onKeyDown }} />
      )}
    </div>
  )
}
