import { useRef, useState, type FormEvent } from 'react'
import { Button, confirmAction, useResource } from '@oneirodex/ui'
import { addGuide, fetchGuides, removeGuide, renameGuide, type Guide } from '../api/guides'
import { showToast } from '../utils/toast'
import { GuideReader } from './GuideReader'
import './Guides.css'

const KIND = { pdf: 'PDF', text: 'Text', markdown: 'Markdown' }

export function placeText(guide: Guide): string {
  if (guide.place == null) return 'Not started'
  if (guide.kind === 'pdf') return `On page ${guide.place}`
  if (guide.place >= 0.995) return 'Read to the end'
  return `${Math.round(guide.place * 100)}% read`
}

/** Walkthroughs kept with the game. Everyone reads; librarians add and remove. */
export function GuidesPanel({ gameUuid, canEdit }: { gameUuid: string; canEdit: boolean }) {
  const { data, reload } = useResource(['guides', gameUuid], ({ signal }) =>
    fetchGuides(gameUuid, { signal }),
  )
  // The place reached here, ahead of the list from the server.
  const [places, setPlaces] = useState<Record<number, number | null>>({})
  const [reading, setReading] = useState<Guide | null>(null)
  const [naming, setNaming] = useState<{ id: number; title: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const picker = useRef<HTMLInputElement>(null)

  async function change(work: () => Promise<unknown>, fallback: string) {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (err) {
      setError((err as Error)?.message || fallback)
    } finally {
      setBusy(false)
      reload()
    }
  }

  async function add(files: File[]) {
    await change(async () => {
      for (const file of files) await addGuide(gameUuid, file)
      showToast(files.length === 1 ? 'Walkthrough added' : 'Walkthroughs added', 'success')
    }, 'Couldn’t add that file.')
  }

  async function rename(event: FormEvent) {
    event.preventDefault()
    if (!naming?.title.trim()) return
    await change(() => renameGuide(gameUuid, naming.id, naming.title), 'Couldn’t rename it.')
    setNaming(null)
  }

  async function remove(guide: Guide) {
    const sure = await confirmAction({
      title: `Remove ${guide.title}?`,
      body: 'The file is deleted from the server, for everyone.',
      confirmLabel: 'Remove walkthrough',
      tone: 'danger',
    })
    if (sure) await change(() => removeGuide(gameUuid, guide.id), 'Couldn’t remove it.')
  }

  if (!data || (!data.length && !canEdit)) return null
  const guides = data.map((guide) => ({ ...guide, place: places[guide.id] ?? guide.place }))
  return (
    <section className="od-details-page__section od-guides" id="walkthroughs">
      <h2>Walkthroughs</h2>
      {data.length ? (
        <ul className="od-guides__list">
          {guides.map((guide) => (
            <li key={guide.id}>
              <button type="button" className="od-guides__open" onClick={() => setReading(guide)}>
                <strong>{guide.title}</strong>
                <span>
                  {KIND[guide.kind]} · {placeText(guide)}
                </span>
              </button>
              {naming?.id === guide.id ? (
                <form onSubmit={(event) => void rename(event)}>
                  <input
                    type="text"
                    aria-label="Name"
                    maxLength={160}
                    value={naming.title}
                    onChange={(event) => setNaming({ id: guide.id, title: event.target.value })}
                  />{' '}
                  <Button type="submit" size="sm" disabled={busy}>
                    Save
                  </Button>
                </form>
              ) : canEdit ? (
                <span className="od-guides__edit">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setNaming({ id: guide.id, title: guide.title })}
                  >
                    Rename
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void remove(guide)}>
                    Remove
                  </Button>
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="od-details-page__muted">
          Keep a guide, map or FAQ with the game: PDF, text or Markdown, up to 64 MB.
        </p>
      )}
      {canEdit ? (
        <>
          <input
            ref={picker}
            type="file"
            hidden
            multiple
            accept=".pdf,.txt,.md,.markdown,application/pdf,text/plain,text/markdown"
            aria-label="Walkthrough files"
            onChange={(event) => {
              const files = [...(event.target.files ?? [])]
              event.target.value = ''
              if (files.length) void add(files)
            }}
          />
          <Button type="button" disabled={busy} onClick={() => picker.current?.click()}>
            {busy ? 'Working…' : 'Add a walkthrough'}
          </Button>
        </>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {reading ? (
        <GuideReader
          gameUuid={gameUuid}
          guide={reading}
          onClose={(place) => {
            setPlaces({ ...places, [reading.id]: place })
            setReading(null)
          }}
        />
      ) : null}
    </section>
  )
}
