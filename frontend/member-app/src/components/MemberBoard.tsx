import { useMemo, type ComponentProps, type ReactNode } from 'react'
import { PanelBoard, useShellConfig, useViewer, type WidgetItem } from '@oneirodex/ui'

const memberMins = () => ({ w: 3, h: 1 })

/** The layouts every member page starts with, beside the ones a member saves. */
const builtInLayouts = (layout: () => WidgetItem[]) => {
  const allAt = (w: number) => () => layout().map((item) => ({ ...item, x: 0, w }))
  return [
    { id: 'default', label: 'Default', layout },
    { id: 'one-column', label: 'One column', layout: allAt(12) },
    { id: 'two-columns', label: 'Two columns', layout: allAt(6) },
  ]
}

/**
 * A member page made of panels. Panels are as tall as what they hold, and the
 * arrangement is remembered on this device for each member.
 */
export function MemberBoard({
  id,
  label,
  noun = 'panel',
  panels,
  labels,
  layout,
  cards = true,
  ...board
}: {
  id: string
  label: string
  noun?: string
  panels: Record<string, ReactNode>
  labels: Record<string, string>
  /** Keep one identity between renders: a module-level function or a memo. */
  layout: () => WidgetItem[]
} & Pick<
  ComponentProps<typeof PanelBoard>,
  'cards' | 'lockable' | 'menu' | 'hiddenPanels' | 'lead' | 'onOrder' | 'reveal' | 'Actions'
>) {
  const { username = '' } = useShellConfig() as { username?: string }
  // A guest moves panels for themselves, not for the member who lent the browser.
  const { isGuest } = useViewer()
  const storageKey = `od-board-${id}-v1:${isGuest ? 'guest:' : ''}${encodeURIComponent(username)}`
  const templates = useMemo(() => builtInLayouts(layout), [layout])
  return (
    <PanelBoard
      key={storageKey}
      boardId={id}
      noun={noun}
      storageKey={storageKey}
      widgets={panels}
      widgetLabels={labels}
      defaultLayout={layout}
      minsFn={memberMins}
      layoutLabel={`${label} layout`}
      boardAriaLabel={label}
      templates={templates}
      contentSized
      cards={cards}
      {...board}
    />
  )
}
