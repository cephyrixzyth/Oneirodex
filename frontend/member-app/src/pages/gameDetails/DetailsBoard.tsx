import { useLocation } from 'react-router-dom'
import type { ReactNode } from 'react'
import { MemberBoard } from '../../components/MemberBoard'

const LABELS = {
  story: 'Summary',
  facts: 'Details',
  tools: 'Library tools',
  related: 'Related media',
  more: 'More like this',
  trailers: 'Trailers and videos',
}

const defaultLayout = () => [
  { id: 'story', x: 0, y: 0, w: 8, h: 1 },
  { id: 'facts', x: 8, y: 0, w: 4, h: 1 },
  { id: 'tools', x: 0, y: 1, w: 12, h: 1 },
  { id: 'related', x: 0, y: 2, w: 12, h: 1 },
  { id: 'more', x: 0, y: 3, w: 12, h: 1 },
  { id: 'trailers', x: 0, y: 4, w: 12, h: 1 },
]

/**
 * Everything below a game's title and Play buttons, as panels. One arrangement
 * serves every game. Panels decide for themselves whether they have anything
 * to show, and one that has nothing takes no space.
 */
export function DetailsBoard({ panels }: { panels: Record<keyof typeof LABELS, ReactNode> }) {
  // Links such as #updates and #cheats point into the tools.
  const { hash } = useLocation()
  return (
    <div className="od-details-board">
      <MemberBoard
        id="game-details"
        label="Game details"
        labels={LABELS}
        layout={defaultLayout}
        cards={false}
        menu
        reveal={hash ? 'tools' : null}
        panels={panels}
      />
    </div>
  )
}
