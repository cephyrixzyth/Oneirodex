import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, useShellConfig } from '@oneirodex/ui'
import { fetchCaptures, type Capture, type CapturePage } from '../api/captures'
import { ContextBar } from '../chrome/ContextBar'
import { CaptureGrid } from '../components/CaptureGrid'
import { EmptyNote } from '../components/EmptyNote'
import { PageStatus } from '../components/PageStatus'
import { showToast } from '../utils/toast'

/** Every screenshot and clip this member may see, newest first. */
export function CapturesPage() {
  const shell = useShellConfig()
  const [params, setParams] = useSearchParams()
  const game = params.get('game') || ''
  const kind = params.get('kind') || ''
  const only = params.get('only') || ''
  const [captures, setCaptures] = useState<Capture[] | null>(null)
  const [first, setFirst] = useState<CapturePage | null>(null)
  const [games, setGames] = useState<NonNullable<CapturePage['games']>>([])
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setCaptures(null)
    setError(null)
    setPage(1)
    fetchCaptures({ game, kind, only }, 1, { signal: controller.signal }).then(
      (answer) => {
        setFirst(answer)
        setCaptures(answer.captures)
        setMore(answer.more)
        if (answer.games) setGames(answer.games)
      },
      (err) => {
        if (!controller.signal.aborted) setError(err)
      },
    )
    return () => controller.abort()
  }, [game, kind, only, retry])

  // Opened on one game, the list of games has not been read yet.
  const needGames = Boolean(game) && !games.length
  useEffect(() => {
    if (!needGames) return undefined
    const controller = new AbortController()
    fetchCaptures({}, 1, { signal: controller.signal }).then(
      (answer) => setGames(answer.games || []),
      () => {},
    )
    return () => controller.abort()
  }, [needGames])

  function pick(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  async function loadMore() {
    setBusy(true)
    try {
      const answer = await fetchCaptures({ game, kind, only }, page + 1)
      const known = new Set((captures || []).map((one) => one.id))
      setCaptures([...(captures || []), ...answer.captures.filter((one) => !known.has(one.id))])
      setPage(page + 1)
      setMore(answer.more)
    } catch {
      showToast('Could not load more. Try again.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const filtered = Boolean(game || kind || only)
  return (
    <>
      {shell.enableNewChrome ? (
        <ContextBar summary={captures ? `${captures.length}${more ? '+' : ''} shown` : null} />
      ) : null}
      <div className="od-more-page od-captures">
        <div className="od-captures__filters">
          <label>
            Game
            <select value={game} onChange={(event) => pick('game', event.target.value)}>
              <option value="">All games</option>
              {games.map((one) => (
                <option key={one.uuid} value={one.uuid}>
                  {one.name} ({one.captures})
                </option>
              ))}
            </select>
          </label>
          <label>
            Kind
            <select value={kind} onChange={(event) => pick('kind', event.target.value)}>
              <option value="">Screenshots and clips</option>
              <option value="image">Screenshots</option>
              <option value="clip">Clips</option>
            </select>
          </label>
          <label>
            Show
            <select value={only} onChange={(event) => pick('only', event.target.value)}>
              <option value="">Mine and shared</option>
              <option value="mine">Only mine</option>
              <option value="unmatched">Without a game</option>
            </select>
          </label>
        </div>
        <PageStatus
          loading={!captures && !error}
          error={error}
          errorMessage="Unable to load the captures."
          loadingMessage="Loading captures…"
          onRetry={() => setRetry((count) => count + 1)}
        />
        {captures && !captures.length ? (
          <EmptyNote>
            {filtered
              ? 'Nothing matches these choices.'
              : first?.set_up
                ? 'No captures yet. Put screenshots and clips in the folder with your name inside the captures folder, and they appear here within ten minutes.'
                : 'There is no captures folder yet. An admin can add one; Admin, System, Server says how.'}
          </EmptyNote>
        ) : null}
        {captures?.length ? (
          <CaptureGrid
            captures={captures}
            onChanged={(changed) =>
              setCaptures((all) =>
                (all || []).map((one) => (one.id === changed.id ? changed : one)),
              )
            }
          />
        ) : null}
        {more ? (
          <Button disabled={busy} onClick={() => void loadMore()}>
            {busy ? 'Loading…' : 'Show more'}
          </Button>
        ) : null}
      </div>
    </>
  )
}
