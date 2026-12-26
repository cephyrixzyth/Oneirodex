import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchGameCollecting, type GameCollecting } from '../../api/shelf'

/** The series a game is in, and whether the LAN download cache has seen it. */
export function CollectingFacts({ gameUuid }: { gameUuid?: string }) {
  const [data, setData] = useState<GameCollecting | null>(null)

  useEffect(() => {
    if (!gameUuid) return undefined
    const controller = new AbortController()
    setData(null)
    // Extra detail only: without it the page simply does not mention either.
    fetchGameCollecting(gameUuid, { signal: controller.signal })
      .then(setData)
      .catch(() => {})
    return () => controller.abort()
  }, [gameUuid])

  const cache = data?.lan_cache
  return (
    <>
      {data?.series?.length ? (
        <>
          <dt>Series</dt>
          <dd>
            {data.series.map((series, index) => (
              <span key={series.id}>
                {index ? ', ' : ''}
                <Link to={`/shelf/series/${series.id}`}>{series.name}</Link>
                {series.missing ? ` (${series.missing} missing)` : ''}
              </span>
            ))}
          </dd>
        </>
      ) : null}
      {cache ? (
        <>
          <dt>Download cache</dt>
          <dd>
            {cache.last_used_at
              ? `Seen, last used ${new Date(cache.last_used_at).toLocaleDateString()}`
              : 'Seen'}
          </dd>
        </>
      ) : null}
    </>
  )
}
