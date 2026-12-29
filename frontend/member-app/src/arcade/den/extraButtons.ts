import { CHORDS } from './instruments'
import type { DenAction, DenThingView } from './den'
import { isTv, LOADS } from './things'

export interface ExtraButton {
  label: string
  action: DenAction
  extra?: number
  disabled?: boolean
}

/** What tape players, music, TVs and instruments can do, for the page and for the board. */
export function extraButtons(thing: DenThingView): ExtraButton[] {
  const { kind, on, loaded } = thing
  const power: ExtraButton = {
    label: on ? 'Switch off' : kind === 'vcr' ? 'Play the tape' : 'Play music',
    action: 'power',
    disabled: !loaded,
  }
  if (kind in LOADS)
    return [
      power,
      { label: 'Play or pause', action: 'pause', disabled: !on },
      { label: kind === 'vcr' ? 'Back' : 'Song before', action: 'skip-back', disabled: !on },
      { label: kind === 'vcr' ? 'Ahead' : 'Next song', action: 'skip', disabled: !on },
      {
        label: kind === 'vcr' ? 'Take the tape out' : 'Take the cassette out',
        action: 'eject',
        disabled: !loaded,
      },
    ]
  if (kind === 'jukebox')
    return [
      power,
      { label: 'Play or pause', action: 'pause', disabled: !on },
      { label: 'Song before', action: 'skip-back', disabled: !on },
      { label: 'Next song', action: 'skip', disabled: !on },
    ]
  if (isTv(thing))
    return [
      { label: on ? 'Switch the TV off' : 'Watch TV', action: 'power' },
      { label: 'Next channel', action: 'channel' },
    ]
  if (kind === 'guitar')
    return [
      { label: 'Strum', action: 'hit' },
      ...CHORDS.map(({ name }, index) => ({
        label: `Chord ${name}`,
        action: 'hit' as const,
        extra: index,
      })),
    ]
  if (kind === 'drums')
    return [{ label: thing.rolling ? 'Stop' : 'Start the beat', action: 'roll' }]
  return []
}
