import { CapturesPanel } from '../../components/CapturesPanel'
import { GuidesPanel } from '../../components/GuidesPanel'
import { MyCopiesPanel } from '../../components/MyCopiesPanel'
import { NotebookPanel } from '../../components/NotebookPanel'
import { RunsPanel } from '../../components/scores/RunsPanel'
import { ScoresPanel } from '../../components/scores/ScoresPanel'
import { SpeedrunRecords } from '../../components/tracking/SpeedrunRecords'
import { SpendingPanel } from '../../components/tracking/SpendingPanel'
import { DetailsHistorySection } from './DetailsHistorySection'
import type { DetailsGame } from './detailsTypes'
import type { DetailsTab } from './DetailsTabs'

/** What a guest may open; everything else is the member's own, or changes something. */
const GUEST_TABS = new Set(['soundtrack', 'specs'])

export const tabsFor = (tabs: DetailsTab[], isGuest: boolean): DetailsTab[] =>
  isGuest ? tabs.filter((tab) => GUEST_TABS.has(tab.id)) : tabs

/** The tabs that hold what this member keeps about a game. */
export function myTabs(game: DetailsGame, playHref: string | null): DetailsTab[] {
  return [
    {
      // INSP-18: this member's own copies. Private to them.
      id: 'copies',
      label: 'My copies',
      content: (
        <>
          <MyCopiesPanel game={game} canStart={Boolean(playHref)} />
          <SpendingPanel gameUuid={game.uuid} />
        </>
      ),
    },
    { id: 'captures', label: 'Captures', content: <CapturesPanel gameUuid={game.uuid} /> },
    { id: 'notes', label: 'Notes', content: <NotebookPanel gameUuid={game.uuid} /> },
    {
      id: 'scores',
      label: 'Scores and runs',
      content: (
        <>
          <ScoresPanel gameUuid={game.uuid} />
          <SpeedrunRecords gameUuid={game.uuid} />
          <RunsPanel gameUuid={game.uuid} />
        </>
      ),
    },
    {
      id: 'walkthroughs',
      label: 'Walkthroughs',
      content: <GuidesPanel gameUuid={game.uuid} canEdit={Boolean(game.can_edit)} />,
    },
    {
      // The game's timeline plus this member's own activity with it.
      id: 'history',
      label: 'History',
      content: <DetailsHistorySection game={game} />,
    },
  ]
}
