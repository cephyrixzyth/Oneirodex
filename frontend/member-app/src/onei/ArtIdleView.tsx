import { useEffect, useState } from 'react'
import { fetchBrowseGames } from '../api/browse'
import { fetchGameDetails } from '../api/gameDetails'
import { coverUrl } from '../utils/coverUrl'
import { aboveDialogs } from './idleState'

const EACH_MS = 12_000
/** Games without a wide picture are passed over; give up after this many in a row. */
const PATIENCE = 12

interface Picture {
  url: string
  name: string
  key: number
}

interface WideGame {
  uuid: string
  name?: string
  backdrop_url?: string | null
  screenshots?: string[] | null
}

const shuffled = <T,>(list: T[]) =>
  list
    .map((item) => ({ item, at: Math.random() }))
    .sort((a, b) => a.at - b.at)
    .map(({ item }) => item)

async function somePage(signal: AbortSignal): Promise<WideGame[]> {
  const page = async (at: number) =>
    fetchBrowseGames({ per_page: 48, page: at, sort_by: 'date_identified' }, { signal })
  const first = await page(1)
  const pages = Number(first?.pages) || 1
  const at = 1 + Math.floor(Math.random() * pages)
  const data = at === 1 ? first : await page(at)
  return shuffled(Array.isArray(data?.games) ? data.games : [])
}

async function pictureOf(uuid: string, signal: AbortSignal): Promise<Omit<Picture, 'key'> | null> {
  const game: WideGame = await fetchGameDetails(uuid, { signal })
  const shots = Array.isArray(game?.screenshots) ? game.screenshots : []
  const url = game?.backdrop_url || shots[Math.floor(Math.random() * shots.length)]
  if (!url) return null
  const image = new Image()
  image.src = coverUrl(url)
  await image.decode()
  return { url: image.src, name: game.name || '' }
}

/**
 * The idle screen as a slow slideshow of wide pictures from the member's own
 * library. With none to show, it says so and hands over to Onei.
 */
export function ArtIdleView({ onEmpty }: { onEmpty: () => void }) {
  const [pictures, setPictures] = useState<Picture[]>([])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let timer = 0
    let games: WideGame[] = []
    let key = 0
    const showNext = async () => {
      for (let missed = 0; missed < PATIENCE; missed += 1) {
        if (!games.length) games = await somePage(signal)
        const game = games.pop()
        if (!game) break
        const picture = await pictureOf(game.uuid, signal).catch(() => null)
        if (signal.aborted) return
        if (!picture) continue
        key += 1
        const shown = { ...picture, key }
        // The one before stays underneath while the new one fades in.
        setPictures((before) => [...before.slice(-1), shown])
        timer = window.setTimeout(run, EACH_MS)
        return
      }
      if (key) timer = window.setTimeout(run, EACH_MS)
      else onEmpty()
    }
    const run = () => {
      showNext().catch(() => {
        if (!signal.aborted && !key) onEmpty()
      })
    }
    run()
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [onEmpty])

  const last = pictures[pictures.length - 1]
  return (
    <div
      ref={aboveDialogs}
      popover="manual"
      className="od-onei-idle"
      data-testid="art-idle"
      role="img"
      aria-label={last?.name || ''}
    >
      {pictures.map((picture) => (
        <img key={picture.key} className="od-onei-idle__art" src={picture.url} alt="" />
      ))}
      <div className="od-onei-idle__words" aria-hidden="true">
        {last ? (
          <p key={last.key} className="od-onei-idle__caption">
            {last.name}
          </p>
        ) : null}
      </div>
    </div>
  )
}
