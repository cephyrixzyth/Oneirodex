import { createElement, type ReactNode } from 'react'

/** A chapter as the server sends it: plain elements, never markup. */
export type BookNode = string | [string, BookAttributes | null, BookNode[]]

export interface BookAttributes {
  href?: string
  to?: number
  id?: string
  src?: string
  alt?: string
  anchor?: string
  colspan?: number
  rowspan?: number
}

/** The server keeps to these too; a second look costs nothing. */
const TAGS = new Set(
  (
    'h1 h2 h3 h4 h5 h6 p ul ol li dl dt dd blockquote pre code strong b em i u s sub sup small br hr ' +
    'table thead tbody tfoot tr th td caption figure figcaption span'
  ).split(' '),
)
const EMPTY = new Set(['br', 'hr'])

export function BookContent({
  nodes,
  pictureUrl,
  onJump,
}: {
  nodes: BookNode[]
  pictureUrl: (name: string) => string
  onJump: (chapter: number, anchor: string) => void
}) {
  const draw = (node: BookNode, key: number): ReactNode => {
    if (typeof node === 'string') return node
    const [tag, attributes, children] = node
    const at = attributes ?? {}
    const mark = at.anchor ? { 'data-anchor': at.anchor } : {}
    const inner = children.map(draw)
    if (tag === 'img') {
      return <img key={key} {...mark} src={pictureUrl(at.src ?? '')} alt={at.alt ?? ''} />
    }
    if (tag === 'a') {
      const { to, id, href } = at
      if (to !== undefined) {
        return (
          <button
            key={key}
            {...mark}
            type="button"
            className="od-guide__jump"
            onClick={() => onJump(to, id ?? '')}
          >
            {inner}
          </button>
        )
      }
      if (href && /^https?:\/\//i.test(href)) {
        return (
          <a key={key} {...mark} href={href} target="_blank" rel="noreferrer">
            {inner}
          </a>
        )
      }
      return (
        <span key={key} {...mark}>
          {inner}
        </span>
      )
    }
    if (!TAGS.has(tag)) return inner
    const spans = tag === 'td' || tag === 'th' ? { colSpan: at.colspan, rowSpan: at.rowspan } : {}
    return createElement(tag, { key, ...mark, ...spans }, ...(EMPTY.has(tag) ? [] : [inner]))
  }
  return <>{nodes.map(draw)}</>
}
