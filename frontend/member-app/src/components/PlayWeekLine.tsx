import { useResource } from '@oneirodex/ui'
import { fetchPlayWeek, type PlayWeek } from '../api/playtime'

export function spell(seconds: number) {
  const minutes = Math.round(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (!hours) return `${minutes} min`
  return rest ? `${hours} h ${rest} min` : `${hours} h`
}

/** The last seven days in one plain sentence, against this member's usual week. */
export function weekSentence(week: PlayWeek): string {
  const usual = week.usual_seconds
  if (!week.seconds) {
    return usual
      ? `Nothing played in the last 7 days. Your usual week is ${spell(usual)}.`
      : 'Nothing played in the last 7 days.'
  }
  const games = week.games === 1 ? '1 game' : `${week.games} games`
  const parts = [`You played ${spell(week.seconds)} across ${games} in the last 7 days`]
  if (usual !== null) {
    const difference = week.seconds - usual
    // Within a tenth of the usual (or ten minutes) is the same week in practice.
    if (Math.abs(difference) <= Math.max(600, usual * 0.1)) parts.push(', about your usual')
    else
      parts.push(`, ${spell(Math.abs(difference))} ${difference > 0 ? 'more' : 'less'} than usual`)
  }
  parts.push('.')
  if (week.top_game && week.games > 1) {
    parts.push(` Most of it went to ${week.top_game.name} (${spell(week.top_game.seconds)}).`)
  }
  return parts.join('')
}

export function PlayWeekLine() {
  const { data } = useResource(['playtime', 'week'], ({ signal }) => fetchPlayWeek({ signal }))
  // An extra, not the page: when it cannot load, the page says nothing about it.
  return data ? <p className="od-playtime__week">{weekSentence(data)}</p> : null
}
