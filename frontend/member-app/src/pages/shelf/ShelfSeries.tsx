import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, useResource, useViewer } from '@oneirodex/ui'
import {
  fetchSeries,
  fetchSeriesList,
  findSeries,
  type SeriesGame,
  type SeriesSummary,
} from '../../api/shelf'
import { createRequest, fetchRequests } from '../../api/wishlist'
import { EmptyNote } from '../../components/EmptyNote'
import { PageStatus } from '../../components/PageStatus'
import { showToast } from '../../utils/toast'

export function progressText({ have, missing }: SeriesSummary) {
  return missing ? `${have} of ${have + missing}` : `All ${have}`
}

function Cover({ url }: { url?: string | null }) {
  const [broken, setBroken] = useState(false)
  return url && !broken ? (
    <img
      src={url}
      alt=""
      loading="lazy"
      className="od-myshelf__cover"
      onError={() => setBroken(true)}
    />
  ) : (
    <span className="od-myshelf__cover" aria-hidden="true" />
  )
}

/** Asks for series a few games at a time, so the button can say how far it is. */
function LookUp({ waiting, onStep }: { waiting: number; onStep: () => Promise<void> }) {
  const [left, setLeft] = useState<number | null>(null)
  const [error, setError] = useState<unknown>(null)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])

  async function run() {
    setError(null)
    setLeft(waiting)
    try {
      let step = await findSeries()
      while (live.current && step.waiting > 0 && step.looked_up > 0) {
        setLeft(step.waiting)
        step = await findSeries()
      }
    } catch (err) {
      setError(err)
    } finally {
      await onStep()
      setLeft(null)
    }
  }

  return (
    <div className="od-myshelf__bar">
      <p className="od-myshelf__quiet" role="status">
        {left === null
          ? `${waiting} ${waiting === 1 ? 'game has' : 'games have'} not been looked up yet. New games are looked up after each scan.`
          : `Looking up series, ${left} to go…`}
      </p>
      <Button type="button" disabled={left !== null} onClick={() => void run()}>
        Look up now
      </Button>
      <PageStatus inline error={error} />
    </div>
  )
}

export function SeriesList() {
  const { isAdmin, isLibrarian } = useViewer()
  const { data, loading, error, reload } = useResource(['series'], fetchSeriesList)
  return (
    <>
      <PageStatus
        loading={loading}
        error={error}
        errorMessage="Unable to load series."
        loadingMessage="Loading series…"
        onRetry={reload}
      />
      {data && data.waiting > 0 && (isAdmin || isLibrarian) ? (
        <LookUp waiting={data.waiting} onStep={reload} />
      ) : null}
      {data && data.series.length === 0 ? (
        <EmptyNote>No series yet. They come from IGDB, for games that are matched there.</EmptyNote>
      ) : null}
      <ul className="od-myshelf__grid">
        {data?.series.map((series) => (
          <li key={series.id}>
            <Link to={`/shelf/series/${series.id}`} className="od-myshelf__tile">
              <Cover url={series.cover_url} />
              <span className="od-myshelf__name">{series.name}</span>
              <span className="od-myshelf__quiet">{progressText(series)}</span>
              <meter
                className="od-myshelf__meter"
                min={0}
                max={series.have + series.missing}
                value={series.have}
                aria-label={`${series.name}: ${progressText(series)}`}
              />
            </Link>
          </li>
        ))}
      </ul>
    </>
  )
}

const STATE: Record<SeriesGame['state'], string> = {
  have: 'In the library',
  missing: 'Missing',
  upcoming: 'Not out yet',
}

function SeriesTile({
  game,
  wished,
  onWish,
}: {
  game: SeriesGame
  wished: boolean
  onWish: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)

  async function wish() {
    setBusy(true)
    try {
      await createRequest({ title: game.name })
      await onWish()
      showToast(`${game.name} is on your wishlist`, 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not add it to your wishlist', 'error')
    } finally {
      setBusy(false)
    }
  }

  const body = (
    <>
      <Cover url={game.cover_url} />
      <span className="od-myshelf__name">{game.name}</span>
      <span className="od-myshelf__quiet">
        {[game.date?.slice(0, 4), STATE[game.state]].filter(Boolean).join(' · ')}
      </span>
    </>
  )
  if (game.uuid) {
    return (
      <Link to={`/game_details/${encodeURIComponent(game.uuid)}`} className="od-myshelf__tile">
        {body}
      </Link>
    )
  }
  return (
    <div className="od-myshelf__tile is-missing">
      {body}
      <Button
        type="button"
        disabled={busy || wished}
        aria-label={`Add ${game.name} to wishlist`}
        onClick={() => void wish()}
      >
        {wished ? 'On your wishlist' : 'Add to wishlist'}
      </Button>
    </div>
  )
}

export function SeriesDetail({ id }: { id: string }) {
  const { isChild } = useViewer()
  const { data, loading, error, reload } = useResource(['series', id], ({ signal }) =>
    fetchSeries(id, { signal }),
  )
  const wishes = useResource(['wishlist', 'mine'], fetchRequests, { enabled: !isChild })
  const wished = new Set(
    wishes.data?.requests
      .filter((row) => ['pending', 'approved'].includes(row.status))
      .map((row) => row.title.toLowerCase()),
  )
  return (
    <>
      <p>
        <Link to="/shelf?view=series">All series</Link>
      </p>
      <PageStatus
        loading={loading}
        error={error}
        errorMessage="Unable to load this series."
        loadingMessage="Loading the series…"
        onRetry={reload}
      />
      {data ? (
        <>
          <h2 className="od-myshelf__heading">
            {data.name} <span className="od-myshelf__quiet">{progressText(data)}</span>
          </h2>
          <ul className="od-myshelf__grid">
            {data.games.map((game) => (
              <li key={game.igdb_id}>
                <SeriesTile
                  game={game}
                  wished={wished.has(game.name.toLowerCase())}
                  onWish={wishes.reload}
                />
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  )
}
