import './LetterStrip.css'

export interface LetterPage {
  letter: string
  page: number
}

const ALPHABET = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']

/**
 * A to Z over a library sorted by name: each letter opens the page it starts
 * on. Letters with no games stay in place, greyed out, so the strip never
 * shifts under the pointer.
 */
export function LetterStrip({
  letters,
  page,
  onPageChange,
  t = (key: string) => key,
}: {
  letters: LetterPage[]
  page: number
  onPageChange: (page: number) => void
  t?: (key: string, vars?: any) => string
}) {
  const pageOf = new Map(letters.map((row) => [row.letter, row.page]))
  // Follow the list: Z comes first when it is sorted Z to A.
  const descending =
    letters.length > 1 &&
    ALPHABET.indexOf(letters[letters.length - 1].letter) < ALPHABET.indexOf(letters[0].letter)
  const shown = descending ? [...ALPHABET].reverse() : ALPHABET

  return (
    <nav className="od-letter-strip" aria-label={t('Jump to letter')}>
      {shown.map((letter) => {
        const target = pageOf.get(letter)
        return (
          <button
            key={letter}
            type="button"
            className="od-letter-strip__letter"
            disabled={target === undefined}
            aria-current={target === page ? 'true' : undefined}
            aria-label={letter === '#' ? t('Numbers and symbols') : letter}
            onClick={() => target !== undefined && onPageChange(target)}
          >
            {letter}
          </button>
        )
      })}
    </nav>
  )
}
