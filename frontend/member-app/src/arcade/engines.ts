/** The engine somebody chose for a game in the arcade, remembered on this device. */
const KEY = 'od-arcade-engines'

function read(): Record<string, string> {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || '{}')
    return kept && typeof kept === 'object' && !Array.isArray(kept) ? kept : {}
  } catch {
    return {}
  }
}
export function engineFor(uuid: string) {
  const core = read()[uuid]
  return typeof core === 'string' ? core : ''
}
export function rememberEngine(uuid: string, core: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [uuid]: core }))
  } catch {
    // A private window: the choice lasts as long as the game.
  }
}

export const CORE_NAMES: Record<string, string> = {
  fbneo: 'FinalBurn Neo',
  mame2003_plus: 'MAME 2003-Plus',
  mame2003: 'MAME 2003',
}
