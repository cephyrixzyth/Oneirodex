import type { CabinetPlayer } from './cabinetPlayer'
import { createGallery } from './guns/gallery'
import { createNightShift } from './guns/nightShift'
import { openShooter } from './guns/shooter'
import { GALLERY, NIGHT_SHIFT } from './houseGames'
import { openPractice } from './practice'

const INK = { gallery: '#ffb14a', night: '#9df58b' }

export function openHouse(
  uuid: string,
  onScore: (game: string, score: number, badges: string[]) => void,
): CabinetPlayer {
  if (uuid === GALLERY.uuid)
    return openShooter(
      {
        game: GALLERY,
        title: 'SHARP SHOT',
        help: [
          'Cans, moons, balloons and stars count.',
          'Leave the flower pots alone.',
          'Shoot beside the screen to reload.',
        ],
        color: INK.gallery,
        lives: 0,
        open: createGallery,
      },
      (score, round, players) =>
        onScore(GALLERY.uuid, score, [
          ...(round >= 4 ? ['sharp-eye'] : []),
          ...(players > 1 ? ['two-guns'] : []),
        ]),
    )
  if (uuid === NIGHT_SHIFT.uuid)
    return openShooter(
      {
        game: NIGHT_SHIFT,
        title: 'NIGHT SHIFT',
        help: ['They come up the street. Aim for the head.', 'Shoot beside the screen to reload.'],
        color: INK.night,
        lives: 5,
        open: createNightShift,
      },
      (score, round, players) =>
        onScore(NIGHT_SHIFT.uuid, score, [
          ...(round >= 5 ? ['night-owl'] : []),
          ...(players > 1 ? ['two-guns'] : []),
        ]),
    )
  return openPractice()
}
