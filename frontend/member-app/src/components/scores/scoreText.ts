import type { RecentScore, ScoreKind } from '../../api/evenings'

/** Milliseconds as 1:02:03.450, without the parts that say nothing. */
export function timeText(ms: number, places = 3): string {
  const total = Math.floor(ms / 1000)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = String(total % 60).padStart(2, '0')
  const rest = places
    ? `.${String(ms % 1000)
        .padStart(3, '0')
        .slice(0, places)}`
    : ''
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}${rest}`
    : `${minutes}:${seconds}${rest}`
}

/** "1:02:03.4", "2:05" or "45.5" as milliseconds, or null when it is no time. */
export function readTime(text: string): number | null {
  const match = /^(?:(?:(\d{1,3}):)?(\d{1,3}):)?(\d{1,5})(?:[.,](\d{1,3}))?$/.exec(text.trim())
  if (!match) return null
  const [, hours = '0', minutes = '0', seconds, rest = ''] = match
  if (match[2] !== undefined && Number(seconds) > 59) return null
  if (match[1] !== undefined && Number(minutes) > 59) return null
  const ms =
    (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000 +
    Number(rest.padEnd(3, '0'))
  return ms || null
}

export const scoreText = (kind: ScoreKind, value: number): string =>
  kind === 'time' ? timeText(value) : value.toLocaleString()

const PLAIN: Record<ScoreKind, string> = {
  score: 'High score',
  time: 'Fastest time',
  low: 'Fewest',
}

export const boardName = ({ kind, board }: Pick<RecentScore, 'kind' | 'board'>): string =>
  board ? (kind === 'low' ? `Fewest: ${board}` : board) : PLAIN[kind]
