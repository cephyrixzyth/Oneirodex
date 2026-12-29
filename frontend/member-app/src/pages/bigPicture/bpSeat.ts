import { isThinSeat } from '../../utils/seatMode'
import { showToast } from '../../utils/toast'

export function attractUrl(uuid?: string) {
  const qs = new URLSearchParams({ attract_mode: 'true' })
  if (uuid) qs.set('game', uuid)
  return `/trailers?${qs.toString()}`
}

/**
 * TC-3 honesty on the ten-foot screen: a thin seat can never download or
 * install, so say so at the press instead of failing further away.
 */
export function refuseOnThinSeat() {
  if (!isThinSeat()) return false
  showToast(
    'Browse & social seat — downloads and installs happen on the desktop companion.',
    'info',
  )
  return true
}
