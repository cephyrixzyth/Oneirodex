import { useState } from 'react'
import { Button } from '@oneirodex/ui'
import type { Bookmark, Guide } from '../../api/guides'

export function bookmarkText(guide: Pick<Guide, 'kind'>, { place, label }: Bookmark): string {
  const where =
    guide.kind === 'pdf' || guide.kind === 'comic'
      ? `Page ${place}`
      : guide.kind === 'epub'
        ? `Chapter ${Math.floor(place) + 1}, ${Math.round((place % 1) * 100)}% down`
        : `${Math.round(place * 100)}% down`
  return label ? `${label} (${where.toLowerCase()})` : where
}

/** The member's own marks in a walkthrough. */
export function Bookmarks({
  guide,
  marks,
  onAdd,
  onGo,
  onRemove,
}: {
  guide: Guide
  marks: Bookmark[]
  onAdd: (label: string) => void
  onGo: (place: number) => void
  onRemove: (place: number) => void
}) {
  const [label, setLabel] = useState('')
  return (
    <details className="od-guide__marks">
      <summary>Bookmarks{marks.length ? ` (${marks.length})` : ''}</summary>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          onAdd(label)
          setLabel('')
        }}
      >
        <input
          type="text"
          maxLength={120}
          aria-label="Name of the bookmark"
          placeholder="Name, if you like"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <Button type="submit" size="sm">
          Mark this place
        </Button>
      </form>
      <ul>
        {marks.map((mark) => (
          <li key={mark.place}>
            <Button size="sm" variant="ghost" onClick={() => onGo(mark.place)}>
              {bookmarkText(guide, mark)}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Remove bookmark ${bookmarkText(guide, mark)}`}
              onClick={() => onRemove(mark.place)}
            >
              ×
            </Button>
          </li>
        ))}
      </ul>
    </details>
  )
}
