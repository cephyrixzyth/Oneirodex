import type { ArcadeGame } from '../api/arcade'

export const PRACTICE: ArcadeGame = {
  uuid: 'practice',
  name: 'Practice machine',
  platform: 'ARCADE',
  cover_url: null,
}
/** Machines that are part of the arcade itself. They need no coin and no file. */
export const GALLERY: ArcadeGame = {
  uuid: 'gallery',
  name: 'Sharp Shot',
  platform: 'ARCADE',
  cover_url: null,
}
export const NIGHT_SHIFT: ArcadeGame = {
  uuid: 'night',
  name: 'Night Shift',
  platform: 'ARCADE',
  cover_url: null,
}
export const isHouse = (uuid: string) =>
  [PRACTICE, GALLERY, NIGHT_SHIFT].some((game) => game.uuid === uuid)
