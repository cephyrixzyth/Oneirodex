/** The light guns of each system. The names of the engines' settings are in od_light_gun.js. */
export const GUNS: Record<string, { id: string; name: string }[]> = {
  NES: [{ id: 'zapper', name: 'Zapper' }],
  SNES: [
    { id: 'superscope', name: 'Super Scope' },
    { id: 'snes-justifier', name: 'Justifier' },
  ],
  SEGA_MD: [
    { id: 'menacer', name: 'Menacer' },
    { id: 'md-justifier', name: 'Justifier' },
  ],
  SEGA_MS: [{ id: 'phaser', name: 'Light Phaser' }],
  PSX: [
    { id: 'guncon', name: 'GunCon' },
    { id: 'psx-justifier', name: 'Justifier' },
  ],
  ARCADE: [{ id: 'arcade', name: 'Light gun' }],
}

const KEY = 'od-arcade-guns'
function read(): Record<string, string> {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || '{}')
    return kept && typeof kept === 'object' && !Array.isArray(kept) ? kept : {}
  } catch {
    return {}
  }
}
/** The gun somebody plugged in for a game, remembered on this device; empty for none. */
export function gunFor({ uuid, platform }: { uuid: string; platform: string }) {
  const kept = read()[uuid]
  return GUNS[platform]?.some(({ id }) => id === kept) ? kept : ''
}
export function rememberGun(uuid: string, gun: string) {
  const { [uuid]: _old, ...rest } = read()
  try {
    localStorage.setItem(KEY, JSON.stringify(gun ? { ...rest, [uuid]: gun } : rest))
  } catch {
    // A private window: the choice lasts as long as the game.
  }
}

/**
 * From a place on the glass (0 to 1, from the bottom left) to a place in the
 * picture (0 to 1, from the top left), which may be smaller than the glass.
 */
export function onPicture(u: number, v: number, fit: { x: number; y: number }, curved = false) {
  let x = (u - 0.5) / fit.x
  let y = (v - 0.5) / fit.y
  if (curved) {
    const bend = 1 + 0.05 * (x * x + y * y)
    x *= bend
    y *= bend
  }
  return { x: x + 0.5, y: 0.5 - y }
}
