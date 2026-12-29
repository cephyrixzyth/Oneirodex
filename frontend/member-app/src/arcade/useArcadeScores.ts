import { useCallback, useEffect, useState } from 'react'
import { addScore, fetchScores, type ArcadeScores } from '../api/arcade'
import { badgeName } from './games/badges'

/** The scores and achievements of the game room, and what the last round brought. */
export function useArcadeScores(wanted: boolean) {
  const [scores, setScores] = useState<ArcadeScores | null>(null)
  const [news, setNews] = useState('')

  useEffect(() => {
    if (!wanted) return undefined
    const controller = new AbortController()
    fetchScores({ signal: controller.signal }).then(setScores, () => {})
    return () => controller.abort()
  }, [wanted])

  const keep = useCallback((game: string, score: number, badges: string[]) => {
    addScore(game, score, badges).then(
      ({ fresh, record, ...next }) => {
        setScores(next)
        setNews(
          [
            record && score > 0 ? `${score} is your best so far.` : '',
            ...fresh.map((id) => `New achievement: ${badgeName(id)}.`),
          ]
            .join(' ')
            .trim(),
        )
      },
      () => setNews('This score could not be kept.'),
    )
  }, [])
  return { scores, news, keep }
}
