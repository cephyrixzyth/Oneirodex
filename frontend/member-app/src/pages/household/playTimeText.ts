import type { PlayTime } from '../../api/household'

/** "1 h 15 min"; anything under a minute is "0 min". */
export function hoursText(seconds: number) {
  const minutes = Math.round(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return [hours ? `${hours} h` : '', rest || !hours ? `${rest} min` : ''].filter(Boolean).join(' ')
}

export function playTimeText(state: PlayTime) {
  if (!state.allowed) {
    return state.reason === 'bedtime'
      ? `It is bedtime until ${state.bedtime_end}.`
      : 'Today’s play time is used up.'
  }
  if (state.seconds_left === null) return 'No limit today.'
  return state.reason === 'bedtime'
    ? `${hoursText(state.seconds_left)} left until bedtime.`
    : `${hoursText(state.seconds_left)} left today.`
}
