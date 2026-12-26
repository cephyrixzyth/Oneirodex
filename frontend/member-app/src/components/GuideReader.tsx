import { useEffect, useRef, useState } from 'react'
import { Button, Modal, useResource } from '@oneirodex/ui'
import { fetchGuideText, guidePdfUrl, saveGuidePlace, type Guide } from '../api/guides'
import { Markdown } from '../utils/markdown'
import { PageStatus } from './PageStatus'
import './Guides.css'

const SAVE_AFTER_MS = 800

/** Read a walkthrough where you left off. */
export function GuideReader({
  gameUuid,
  guide,
  onClose,
}: {
  gameUuid: string
  guide: Guide
  /** Called with the place reached, so the list can show it. */
  onClose: (place: number | null) => void
}) {
  const place = useRef(guide.place)
  const waiting = useRef(0)

  function remember(next: number) {
    if (next === place.current) return
    place.current = next
    window.clearTimeout(waiting.current)
    waiting.current = window.setTimeout(save, SAVE_AFTER_MS)
  }

  function save() {
    window.clearTimeout(waiting.current)
    waiting.current = 0
    // A place that was not saved costs a scroll, not an error in the middle of reading.
    if (place.current != null) saveGuidePlace(gameUuid, guide.id, place.current).catch(() => {})
  }

  function close() {
    if (waiting.current) save()
    onClose(place.current)
  }

  return (
    <Modal
      open
      onClose={close}
      label={guide.title}
      panelClassName="od-modal-default__panel od-guide__panel"
      lockScroll
    >
      <header className="od-guide__head">
        <h2>{guide.title}</h2>
        <Button type="button" variant="ghost" onClick={close}>
          Close
        </Button>
      </header>
      {guide.kind === 'pdf' ? (
        <PdfGuide gameUuid={gameUuid} guide={guide} onPlace={remember} />
      ) : (
        <TextGuide gameUuid={gameUuid} guide={guide} onPlace={remember} />
      )}
    </Modal>
  )
}

function TextGuide({
  gameUuid,
  guide,
  onPlace,
}: {
  gameUuid: string
  guide: Guide
  onPlace: (place: number) => void
}) {
  const page = useRef<HTMLDivElement>(null)
  const { data, loading, error, reload } = useResource(
    ['guide-text', gameUuid, guide.id],
    ({ signal }) => fetchGuideText(gameUuid, guide.id, { signal }),
  )

  const start = useRef(guide.place ?? 0)
  useEffect(() => {
    const node = page.current
    if (data && node) node.scrollTop = start.current * (node.scrollHeight - node.clientHeight)
  }, [data])

  return (
    <div
      ref={page}
      className="od-guide__text"
      // Focusable, so the arrow and page keys scroll it.
      tabIndex={0}
      role="document"
      aria-label={guide.title}
      onScroll={({ currentTarget: node }) => {
        const room = node.scrollHeight - node.clientHeight
        if (room > 0) onPlace(Math.round((node.scrollTop / room) * 10_000) / 10_000)
      }}
    >
      <PageStatus
        loading={loading}
        error={error}
        errorMessage="Couldn’t open this walkthrough."
        loadingMessage="Opening…"
        onRetry={reload}
        inline
      />
      {data ? guide.kind === 'markdown' ? <Markdown text={data} /> : <pre>{data}</pre> : null}
    </div>
  )
}

/**
 * The browser's own PDF viewer does the reading. It does not tell the page
 * where you are, so the page number is yours to set.
 */
function PdfGuide({
  gameUuid,
  guide,
  onPlace,
}: {
  gameUuid: string
  guide: Guide
  onPlace: (place: number) => void
}) {
  const [opened] = useState(guide.place ?? 1)
  const [page, setPage] = useState(String(opened))
  const number = Math.max(1, Math.floor(Number(page)) || 1)
  const url = guidePdfUrl(gameUuid, guide.id, opened)
  return (
    <>
      <form className="od-guide__tools" onSubmit={(event) => event.preventDefault()}>
        <label>
          I am on page{' '}
          <input
            type="number"
            min={1}
            value={page}
            onChange={(event) => {
              setPage(event.target.value)
              const next = Math.floor(Number(event.target.value))
              if (next >= 1) onPlace(next)
            }}
          />
        </label>
        <a
          className="od-btn"
          href={guidePdfUrl(gameUuid, guide.id, number)}
          target="_blank"
          rel="noreferrer"
        >
          Open in a new tab
        </a>
      </form>
      <iframe className="od-guide__pdf" src={url} title={guide.title} />
    </>
  )
}
