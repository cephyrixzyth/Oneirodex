import type { ReactNode } from 'react'
import { PanelBoard, useShellConfig, type WidgetItem } from '@oneirodex/ui'

const memberMins = () => ({ w: 3, h: 1 })

/**
 * A member page made of panels. Panels are as tall as what they hold, and the
 * arrangement is remembered on this device for each member.
 */
export function MemberBoard({
  id,
  label,
  panels,
  labels,
  layout,
}: {
  id: string
  label: string
  panels: Record<string, ReactNode>
  labels: Record<string, string>
  /** Module-level, so it keeps one identity between renders. */
  layout: () => WidgetItem[]
}) {
  const { username = '' } = useShellConfig() as { username?: string }
  const storageKey = `od-board-${id}-v1:${encodeURIComponent(username)}`
  return (
    <PanelBoard
      key={storageKey}
      boardId={id}
      noun="panel"
      storageKey={storageKey}
      widgets={panels}
      widgetLabels={labels}
      defaultLayout={layout}
      minsFn={memberMins}
      layoutLabel={`${label} layout`}
      boardAriaLabel={label}
      contentSized
      cards
    />
  )
}
