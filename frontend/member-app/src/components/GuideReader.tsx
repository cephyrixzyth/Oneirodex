import {
  type CSSProperties,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from 'react'
import { Button, Modal, useResource } from '@oneirodex/ui'
import {
  fetchGuideText,
  guidePdfUrl,
  saveGuideBookmarks,
  saveGuidePlace,
  type Bookmark,
  type Guide,
} from '../api/guides'
import { useBpGamepad } from '../pages/bigPicture/useBpGamepad'
import { Markdown } from '../utils/markdown'
import { showToast } from '../utils/toast'
import { Bookmarks, bookmarkText } from './guide/Bookmarks'
import { ComicGuide, EpubGuide, nudge, scrollPage, type Pager } from './guide/BookGuides'
import { nextSize, readSize, SIZES } from './guide/readerSettings'
import { PageStatus } from './PageStatus'
import './Guides.css'

const SAVE_AFTER_MS = 800

interface PartProps {
  gameUuid: string
  guide: Guide
  onPlace: (place: number) => void
  pager: Ref<Pager>
}

/**
 * Read a walkthrough where you left off. Pages turn with the buttons, the
 * keys, or a controller: shoulder buttons or left and right turn, up and down
 * scroll, X keeps the place and B closes.
 */
export function GuideReader({
  gameUuid,
  guide,
  onClose,
}: {
  gameUuid: string
  guide: Guide
  /** Called with the place and marks reached, so the list can show them. */
  onClose: (place: number | null, bookmarks: Bookmark[]) => void
}) {
  const place = useRef(guide.place)
  const waiting = useRef(0)
  const pager = useRef<Pager>(null)
  const [marks, setMarks] = useState<Bookmark[]>(guide.bookmarks ?? [])
  const [size, setSize] = useState(readSize)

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
    onClose(place.current, marks)
  }

  async function keepMarks(next: Bookmark[]) {
    try {
      setMarks(await saveGuideBookmarks(gameUuid, guide.id, next))
      return true
    } catch (error: unknown) {
      showToast(error instanceof Error ? error.message : 'The bookmark was not saved.', 'error')
      return false
    }
  }

  const paged = guide.kind === 'pdf' || guide.kind === 'comic'
  const addMark = async (label: string) => {
    const mark = { place: place.current ?? (paged ? 1 : 0), label }
    const others = marks.filter((entry) => entry.place !== mark.place)
    if (await keepMarks([...others, mark])) showToast(`Marked: ${bookmarkText(guide, mark)}`)
  }

  useBpGamepad((action) => {
    if (action === 'right' || action === 'nextTab') pager.current?.turn(1)
    else if (action === 'left' || action === 'prevTab') pager.current?.turn(-1)
    else if (action === 'down') pager.current?.scroll(1)
    else if (action === 'up') pager.current?.scroll(-1)
    else if (action === 'download') void addMark('')
    else if (action === 'back') close()
  })

  const onKeyDown = (event: KeyboardEvent) => {
    const { target } = event
    if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) return
    if (event.ctrlKey || event.metaKey || event.altKey) return
    if (event.key === 'ArrowRight' || event.key === 'PageDown') pager.current?.turn(1)
    else if (event.key === 'ArrowLeft' || event.key === 'PageUp') pager.current?.turn(-1)
    else return
    event.preventDefault()
  }

  const Part =
    { pdf: PdfGuide, epub: EpubGuide, comic: ComicGuide }[guide.kind as string] ?? TextGuide
  return (
    <Modal
      open
      onClose={close}
      label={guide.title}
      panelClassName="od-modal-default__panel od-guide__panel"
      lockScroll
    >
      <div
        className="od-guide__frame"
        onKeyDown={onKeyDown}
        style={{ '--od-guide-size': size } as CSSProperties}
      >
        <header className="od-guide__head">
          <h2>{guide.title}</h2>
          {paged ? null : (
            <>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Smaller letters"
                disabled={size === SIZES[0]}
                onClick={() => setSize(nextSize(size, -1))}
              >
                A−
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Larger letters"
                disabled={size === SIZES[SIZES.length - 1]}
                onClick={() => setSize(nextSize(size, 1))}
              >
                A+
              </Button>
            </>
          )}
          <Button size="sm" onClick={() => pager.current?.turn(-1)}>
            Back a page
          </Button>
          <Button size="sm" onClick={() => pager.current?.turn(1)}>
            Next page
          </Button>
          <Button type="button" variant="ghost" onClick={close}>
            Close
          </Button>
        </header>
        <Bookmarks
          guide={guide}
          marks={marks}
          onAdd={(label) => void addMark(label)}
          onGo={(to) => pager.current?.go(to)}
          onRemove={(gone) => void keepMarks(marks.filter((mark) => mark.place !== gone))}
        />
        <Part gameUuid={gameUuid} guide={guide} onPlace={remember} pager={pager} />
      </div>
    </Modal>
  )
}

function TextGuide({ gameUuid, guide, onPlace, pager }: PartProps) {
  const page = useRef<HTMLDivElement>(null)
  const { data, loading, error, reload } = useResource(
    ['guide-text', gameUuid, guide.id],
    ({ signal }) => fetchGuideText(gameUuid, guide.id, { signal }),
  )

  const start = useRef(guide.place ?? 0)
  const go = (place: number) => {
    const node = page.current
    if (node) node.scrollTop = place * (node.scrollHeight - node.clientHeight)
  }
  useEffect(() => {
    if (data) go(start.current)
  }, [data])
  useImperativeHandle(pager, () => ({
    turn: (by) => void scrollPage(page.current, by),
    scroll: (by) => nudge(page.current, by),
    go,
  }))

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
 * where you are, so the page number is yours to set, or to turn from here.
 */
function PdfGuide({ gameUuid, guide, onPlace, pager }: PartProps) {
  const [opened, setOpened] = useState(guide.place ?? 1)
  const [page, setPage] = useState(String(opened))
  const number = Math.max(1, Math.floor(Number(page)) || 1)
  const go = (next: number) => {
    if (next < 1) return
    setPage(String(next))
    setOpened(next)
    onPlace(next)
  }
  useImperativeHandle(pager, () => ({
    turn: (by) => go(number + by),
    scroll: (by) => go(number + by),
    go,
  }))
  return (
    <>
      <form
        className="od-guide__tools"
        onSubmit={(event) => {
          event.preventDefault()
          go(number)
        }}
      >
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
      {/* A viewer only looks at the page number when it opens, so a turn opens it again. */}
      <iframe
        key={opened}
        className="od-guide__pdf"
        src={guidePdfUrl(gameUuid, guide.id, opened)}
        title={guide.title}
      />
    </>
  )
}
