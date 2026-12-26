import type { KeyboardEvent, PointerEvent } from 'react'

/** The grip that moves a panel and, on fixed-track boards, its resize edges. */
export function PanelHandles({
  label,
  noun,
  contentSized,
  onGrab,
  onKeyDown,
}: {
  label: string
  noun: string
  contentSized: boolean
  onGrab: (event: PointerEvent<HTMLButtonElement>, axis?: 'x' | 'y' | 'both') => void
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
}) {
  return (
    <>
      <button
        type="button"
        className="od-dash__grip"
        aria-label={
          contentSized
            ? `Move ${label}. Arrow keys reorder.`
            : `Move ${label}. Arrow keys move. Shift with arrow keys resizes.`
        }
        title={
          contentSized
            ? `Drag to swap ${noun}s. Arrow keys reorder.`
            : 'Drag to move. Arrow keys move. Shift with arrow keys resizes.'
        }
        onPointerDown={(event) => onGrab(event)}
        onKeyDown={onKeyDown}
      >
        <span aria-hidden="true">⠿</span>
      </button>
      {!contentSized && (
        <>
          <button
            type="button"
            className="od-dash__resize od-dash__resize--x"
            aria-label={`Resize ${label} width`}
            title="Drag to change width"
            tabIndex={-1}
            onPointerDown={(event) => onGrab(event, 'x')}
          />
          <button
            type="button"
            className="od-dash__resize od-dash__resize--y"
            aria-label={`Resize ${label} height`}
            title="Drag to change height"
            tabIndex={-1}
            onPointerDown={(event) => onGrab(event, 'y')}
          />
          <button
            type="button"
            className="od-dash__resize"
            aria-label={`Resize ${label}`}
            title="Drag corner to resize"
            tabIndex={-1}
            onPointerDown={(event) => onGrab(event, 'both')}
          />
        </>
      )}
    </>
  )
}
