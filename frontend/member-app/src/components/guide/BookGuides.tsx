import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { useResource } from '@oneirodex/ui'
import { fetchBook, fetchChapter, guidePictureUrl, type Guide } from '../../api/guides'
import { PageStatus } from '../PageStatus'
import { BookContent } from './BookContent'

/** What the reader's buttons, keys and controller ask of an open walkthrough. */
export interface Pager {
  turn: (by: 1 | -1) => void
  scroll: (by: 1 | -1) => void
  go: (place: number) => void
}

interface Props {
  gameUuid: string
  guide: Guide
  onPlace: (place: number) => void
  pager: Ref<Pager>
}

/** A page keeps a line or two of the one before, so nothing is lost in between. */
const PAGE = 0.9
const NUDGE = 90

export function scrollPage(node: HTMLElement | null, by: 1 | -1): boolean {
  if (!node) return false
  const room = node.scrollHeight - node.clientHeight
  if (by > 0 ? node.scrollTop >= room - 2 : node.scrollTop <= 1) return false
  node.scrollTop += by * node.clientHeight * PAGE
  return true
}

export const nudge = (node: HTMLElement | null, by: 1 | -1) => {
  if (node) node.scrollTop += by * NUDGE
}

/** How far down, 0 to just under 1, so it never reads as the next chapter. */
const depthOf = (node: HTMLElement) => {
  const room = node.scrollHeight - node.clientHeight
  return room > 0 ? Math.min(0.999, Math.round((node.scrollTop / room) * 1000) / 1000) : 0
}

export function EpubGuide({ gameUuid, guide, onPlace, pager }: Props) {
  const page = useRef<HTMLDivElement>(null)
  const [chapter, setChapter] = useState(Math.floor(guide.place ?? 0))
  /** Where to land once the chapter is there: how far down, or a mark in it. */
  const landing = useRef<number | string>((guide.place ?? 0) % 1)
  const book = useResource(['guide-book', gameUuid, guide.id], ({ signal }) =>
    fetchBook(gameUuid, guide.id, { signal }),
  )
  const chapters = book.data?.chapters ?? []
  const text = useResource(['guide-chapter', gameUuid, guide.id, chapter], ({ signal }) =>
    fetchChapter(gameUuid, guide.id, chapter, { signal }),
  )

  const land = () => {
    const node = page.current
    if (!node) return
    const to = landing.current
    if (typeof to === 'number') node.scrollTop = to * (node.scrollHeight - node.clientHeight)
    else {
      const mark = [...node.querySelectorAll<HTMLElement>('[data-anchor]')].find(
        (entry) => entry.dataset.anchor === to,
      )
      node.scrollTop = mark ? mark.offsetTop - node.offsetTop : 0
    }
  }
  useEffect(() => {
    if (text.data) land()
  }, [text.data])

  const open = (next: number, to: number | string) => {
    landing.current = to
    if (next === chapter) return land()
    setChapter(next)
    onPlace(next + (typeof to === 'number' ? Math.min(to, 0.999) : 0))
  }

  useImperativeHandle(pager, () => ({
    turn(by) {
      if (scrollPage(page.current, by)) return
      if (chapters[chapter + by] !== undefined) open(chapter + by, by > 0 ? 0 : 0.999)
    },
    scroll: (by) => nudge(page.current, by),
    go: (place) => open(Math.floor(place), place % 1),
  }))

  return (
    <>
      {chapters.length > 1 ? (
        <select
          className="od-guide__chapters"
          aria-label="Chapter"
          value={chapter}
          onChange={(event) => open(Number(event.target.value), 0)}
        >
          {chapters.map((title, number) => (
            <option key={number} value={number}>
              {title}
            </option>
          ))}
        </select>
      ) : null}
      <div
        ref={page}
        className="od-guide__text od-guide__book"
        tabIndex={0}
        role="document"
        aria-label={guide.title}
        onScroll={({ currentTarget }) => {
          if (text.data) onPlace(chapter + depthOf(currentTarget))
        }}
      >
        <PageStatus
          loading={text.loading || book.loading}
          error={text.error || book.error}
          errorMessage="Couldn’t open this book."
          loadingMessage="Opening…"
          onRetry={() => {
            book.reload()
            text.reload()
          }}
          inline
        />
        {text.data ? (
          <BookContent
            nodes={text.data}
            pictureUrl={(name) => guidePictureUrl(gameUuid, guide.id, name)}
            onJump={(to, anchor) => open(to, anchor || 0)}
          />
        ) : null}
      </div>
    </>
  )
}

/** Scanned manuals and comics: one picture a page. */
export function ComicGuide({ gameUuid, guide, onPlace, pager }: Props) {
  const page = useRef<HTMLDivElement>(null)
  const [number, setNumber] = useState(guide.place ?? 1)
  const { data, loading, error, reload } = useResource(
    ['guide-book', gameUuid, guide.id],
    ({ signal }) => fetchBook(gameUuid, guide.id, { signal }),
  )
  const pages = data?.pages ?? []
  const shown = Math.min(Math.max(1, number), Math.max(1, pages.length))

  const go = (next: number) => {
    if (next < 1 || next > pages.length) return
    setNumber(next)
    onPlace(next)
    if (page.current) page.current.scrollTop = 0
  }
  useImperativeHandle(pager, () => ({
    turn(by) {
      if (!scrollPage(page.current, by)) go(shown + by)
    },
    scroll: (by) => nudge(page.current, by),
    go,
  }))

  const url = (at: number) => guidePictureUrl(gameUuid, guide.id, pages[at - 1])
  return (
    <>
      {pages.length ? (
        <p className="od-guide__count" role="status">
          Page {shown} of {pages.length}
        </p>
      ) : null}
      <div ref={page} className="od-guide__text od-guide__comic" tabIndex={0}>
        <PageStatus
          loading={loading}
          error={error}
          errorMessage="Couldn’t open this file."
          loadingMessage="Opening…"
          onRetry={reload}
          inline
        />
        {pages.length ? <img src={url(shown)} alt={`Page ${shown} of ${guide.title}`} /> : null}
        {/* The next page is fetched ahead, so turning to it is instant. */}
        {shown < pages.length ? <link rel="prefetch" as="image" href={url(shown + 1)} /> : null}
      </div>
    </>
  )
}
