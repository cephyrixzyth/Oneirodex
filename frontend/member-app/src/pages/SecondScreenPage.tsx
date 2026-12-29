import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, useResource, useShellConfig } from '@oneirodex/ui'
import { fetchPlayingNow, PLAYING_NOW_KEY } from '../api/devices'
import { usesNewChrome } from '../chrome/usesNewChrome'
import { AchievementsPanel } from '../components/AchievementsPanel'
import { CapturesPanel } from '../components/CapturesPanel'
import { EmptyNote } from '../components/EmptyNote'
import { GuidesPanel } from '../components/GuidesPanel'
import { NotebookPanel } from '../components/NotebookPanel'
import { PageStatus } from '../components/PageStatus'
import { RunsPanel } from '../components/scores/RunsPanel'
import { ScoresPanel } from '../components/scores/ScoresPanel'
import '../components/ThingFields.css'
import './HouseholdPages.css'
import './SecondScreenPage.css'

const LOOK_EVERY_MS = 15_000
const TABS = [
  { id: 'guides', label: 'Manual and maps' },
  { id: 'notes', label: 'Notes' },
  { id: 'achievements', label: 'Achievements' },
  { id: 'scores', label: 'Timer and scores' },
  { id: 'captures', label: 'Captures' },
] as const
type TabId = (typeof TABS)[number]['id']

/** Keeps the phone from dimming while it lies beside the game. */
function useScreenOn(wanted: boolean) {
  useEffect(() => {
    if (!wanted || !('wakeLock' in navigator)) return undefined
    let lock: WakeLockSentinel | null = null
    let over = false
    const hold = () => {
      // The browser lets go of it whenever the page is hidden.
      if (document.visibilityState !== 'visible') return
      navigator.wakeLock.request('screen').then(
        (held) => {
          if (over) void held.release()
          else lock = held
        },
        () => {},
      )
    }
    hold()
    document.addEventListener('visibilitychange', hold)
    return () => {
      over = true
      document.removeEventListener('visibilitychange', hold)
      void lock?.release()
    }
  }, [wanted])
}

function Panel({ tab, gameUuid }: { tab: TabId; gameUuid: string }) {
  switch (tab) {
    case 'notes':
      return <NotebookPanel gameUuid={gameUuid} />
    case 'achievements':
      return <AchievementsPanel gameUuid={gameUuid} />
    case 'scores':
      return (
        <>
          <ScoresPanel gameUuid={gameUuid} />
          <RunsPanel gameUuid={gameUuid} />
        </>
      )
    case 'captures':
      return <CapturesPanel gameUuid={gameUuid} />
    default:
      return <GuidesPanel gameUuid={gameUuid} canEdit={false} />
  }
}

/** Open on a phone or tablet: the papers of the game that runs on another screen. */
export function SecondScreenPage() {
  const useNewChrome = usesNewChrome(useShellConfig())
  const { data, loading, error, reload } = useResource(PLAYING_NOW_KEY, fetchPlayingNow, {
    refetchInterval: LOOK_EVERY_MS,
  })
  const [params, setParams] = useSearchParams()
  const tab = TABS.find((entry) => entry.id === params.get('show'))?.id ?? 'guides'
  const [lit, setLit] = useState(true)
  useScreenOn(lit && Boolean(data?.game))
  const game = data?.game

  return (
    <div className="od-more-page od-household od-second">
      {useNewChrome ? null : (
        <div className="od-page-header">
          <h1>Second screen</h1>
        </div>
      )}
      {/* A missed look keeps what is on the page: the phone lies there for hours. */}
      <PageStatus
        loading={loading}
        error={data ? null : error}
        errorMessage="Unable to see what you are playing."
        onRetry={reload}
      />
      {data && !game ? (
        <EmptyNote>
          Leave this open on your phone or tablet. When you start a game on another screen, its
          manual, maps, notes and achievements show here.
        </EmptyNote>
      ) : null}
      {game ? (
        <>
          <header className="od-second__game">
            {game.cover_url ? <img src={game.cover_url} alt="" /> : null}
            <div>
              <h2 className="od-household__heading">
                <Link to={`/game_details/${game.uuid}`}>{game.name}</Link>
              </h2>
              <p className="od-household__quiet" role="status">
                {data.playing ? 'Playing now' : 'Played last. Changes when you start another game.'}
              </p>
            </div>
            {'wakeLock' in navigator ? (
              <label className="od-household__check">
                <input
                  type="checkbox"
                  checked={lit}
                  onChange={(event) => setLit(event.target.checked)}
                />
                Keep this screen on
              </label>
            ) : null}
          </header>
          <nav className="od-second__tabs" aria-label="Show">
            {TABS.map((entry) => (
              <Button
                key={entry.id}
                type="button"
                variant={entry.id === tab ? 'primary' : 'secondary'}
                aria-pressed={entry.id === tab}
                onClick={() => setParams({ show: entry.id }, { replace: true })}
              >
                {entry.label}
              </Button>
            ))}
          </nav>
          <Panel key={`${tab}:${game.uuid}`} tab={tab} gameUuid={game.uuid} />
        </>
      ) : null}
    </div>
  )
}
