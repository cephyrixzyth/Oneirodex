import { t as translate } from '@oneirodex/ui'
import type { LetterPage } from '../library/libraryTypes'
import './LetterStrip.css'

const ALPHABET = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']

/**
 * A to Z over a library sorted by name: each letter goes to its first game. Letters with no games stay in place, greyed out, so the strip never
 * shifts under the pointer.
 */
export function LetterStrip({
  letters,
  onJump,
  t = translate,
}: {
  letters: LetterPage[]
  onJump: (target: LetterPage) => void
  t?: (key: string, vars?: Record<string, string | number>) => string
}) {
  const targets = new Map(letters.map((row) => [row.letter, row]))
  // Follow the list: Z comes first when it is sorted Z to A.
  const descending =
    letters.length > 1 &&
    ALPHABET.indexOf(letters[letters.length - 1].letter) < ALPHABET.indexOf(letters[0].letter)
  const shown = descending ? [...ALPHABET].reverse() : ALPHABET

  return (
    <nav className="od-letter-strip" aria-label={t('Jump to letter')}>
      {shown.map((letter) => {
        const target = targets.get(letter)
        return (
          <button
            key={letter}
            type="button"
            className="od-letter-strip__letter"
            disabled={!target}
            aria-label={letter === '#' ? t('Numbers and symbols') : letter}
            onClick={() => target && onJump(target)}
          >
            {letter}
          </button>
        )
      })}
    </nav>
  )
}
