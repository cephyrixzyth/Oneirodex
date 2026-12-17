import { ActionMenu } from '@oneirodex/ui'
import { SIZE_PRESET_LABELS, type SizePreset } from './dashboardLayout'

const PRESETS: SizePreset[] = ['small', 'medium', 'large', 'full']
const PRESET_SHORT: Record<SizePreset, string> = {
  small: 'S',
  medium: 'M',
  large: 'L',
  full: 'Full',
}

function presetTitle(preset: SizePreset) {
  const name = SIZE_PRESET_LABELS[preset]
  return /width$/i.test(name) ? name : `${name} width`
}

/**
 * Per-widget toolbar: pin (lock position and size), size presets, hide.
 * Hovering a widget shows only a small handle in its corner, so the controls
 * never sit over the widget's own text; pointing at the handle (or tabbing to
 * a control) opens the full strip, and it closes again when the pointer leaves
 * even after one of its buttons was clicked.
 */
export function WidgetChrome({
  label,
  pinned,
  collapsed,
  onToggleCollapse,
  onTogglePin,
  onPreset,
  onHide,
}: {
  label: string
  pinned: boolean
  collapsed: boolean
  onToggleCollapse: () => void
  onTogglePin: () => void
  onPreset: (preset: SizePreset) => void
  onHide: () => void
}) {
  return (
    <div className="od-dash__tools" role="toolbar" aria-label={`${label} controls`}>
      <span className="od-dash__tools-handle" aria-hidden="true">
        {pinned ? '📌' : '⋯'}
      </span>
      <button
        type="button"
        className="od-dash__tool od-dash__tool--collapse"
        aria-expanded={!collapsed}
        aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${label}`}
        onClick={onToggleCollapse}
      >
        {collapsed ? '+' : '−'}
      </button>
      {!collapsed &&
        PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            className="od-dash__tool"
            disabled={pinned}
            title={presetTitle(preset)}
            aria-label={`${label}: ${presetTitle(preset)}`}
            onClick={() => onPreset(preset)}
          >
            {PRESET_SHORT[preset]}
          </button>
        ))}
      <button
        type="button"
        className="od-dash__tool"
        aria-pressed={pinned}
        title={pinned ? 'Unpin: allow move and resize' : 'Pin: lock position and size'}
        aria-label={`${pinned ? 'Unpin' : 'Pin'} ${label}`}
        onClick={onTogglePin}
      >
        {pinned ? '📌' : '📍'}
      </button>
      <button
        type="button"
        className="od-dash__tool"
        disabled={pinned}
        title="Hide this widget"
        aria-label={`Hide ${label}`}
        onClick={onHide}
      >
        ×
      </button>
    </div>
  )
}

/** "Add widget" list in the page bar: one row per hidden widget. */
export function AddWidgetMenu({
  hidden,
  labelFor,
  onAdd,
  open,
  onToggle,
  onDismiss,
}: {
  hidden: string[]
  labelFor: (id: string) => string
  onAdd: (id: string) => void
  open: boolean
  onToggle: () => void
  onDismiss: () => void
}) {
  const label = `Add widget${hidden.length ? ` (${hidden.length})` : ''}`
  return (
    <ActionMenu
      label={label}
      rootClassName="od-dash__add"
      triggerClassName="od-cbtn"
      placement="bottom-start"
      disabled={hidden.length === 0}
      triggerProps={{
        title: hidden.length ? 'Add a widget to the board' : 'Every widget is already on the board',
      }}
      open={open && hidden.length > 0}
      onOpenChange={(next) => (next ? onToggle() : onDismiss())}
      sections={[
        hidden.map((id) => ({
          key: id,
          label: labelFor(id),
          icon: 'widget' as const,
          onSelect: () => onAdd(id),
        })),
      ]}
    >
      {label}
    </ActionMenu>
  )
}
