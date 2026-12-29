import { Fragment, cloneElement, createElement, type ReactElement, type ReactNode } from 'react'

/**
 * The words a page shows, in the language the member picked.
 *
 * Source files keep plain American English. The build (`frontend/shared/i18n`)
 * wraps visible text in these three functions, and `/api/i18n.js` puts the
 * chosen language's catalog on the page before the app starts. With no catalog
 * every function hands the English straight back.
 */
interface Catalog {
  locale: string
  messages: Record<string, string>
}

declare global {
  interface Window {
    __OD_I18N__?: Catalog
  }
}

const messages = (): Record<string, string> | undefined =>
  typeof window === 'undefined' ? undefined : window.__OD_I18N__?.messages

/** Short stable key for an English message. The catalogs are keyed by it. */
export function messageKey(text: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

const known = new Map<string, string>()

/** One message with no moving parts. Unknown text comes back as it was. */
export function t(text: string): string {
  const table = messages()
  if (!table || !text) return text
  let found = known.get(text)
  if (found === undefined) {
    found = table[messageKey(text)] ?? text
    known.set(text, found)
  }
  return found
}

/** Text the server sent. Only for its fixed wording, never for names or titles. */
export function tServer(text: string): string {
  return typeof text === 'string' ? t(text.trim()) : text
}

/** A message with `{0}` places, as plain text. */
export function tf(text: string, values: unknown[]): string {
  return t(text).replace(/\{(\d+)\}/g, (_all, index: string) => String(values[Number(index)]))
}

type Part = string | { value: number } | { element: number; parts: Part[] }
const parsed = new Map<string, Part[]>()

function parse(text: string): Part[] {
  const ready = parsed.get(text)
  if (ready) return ready
  const root: Part[] = []
  const stack: Array<{ element: number; parts: Part[] }> = [{ element: -1, parts: root }]
  let last = 0
  for (const match of text.matchAll(/\{(\d+)\}|<(\d+)>|<\/(\d+)>/g)) {
    const top = stack[stack.length - 1]
    if (match.index > last) top.parts.push(text.slice(last, match.index))
    last = match.index + match[0].length
    if (match[1] !== undefined) top.parts.push({ value: Number(match[1]) })
    else if (match[2] !== undefined) {
      const child = { element: Number(match[2]), parts: [] }
      top.parts.push(child)
      stack.push(child)
    } else if (stack.length > 1) stack.pop()
  }
  if (last < text.length) stack[stack.length - 1].parts.push(text.slice(last))
  parsed.set(text, root)
  return root
}

/** A message with `{0}` values and `<0>…</0>` elements, as React children. */
export function tx(text: string, values: ReactNode[], elements: ReactElement[] = []): ReactNode {
  if (
    !elements.length &&
    values.every((value) => typeof value === 'string' || typeof value === 'number')
  )
    return tf(text, values)
  const build = (parts: Part[]): ReactNode[] =>
    parts.map((part) => {
      if (typeof part === 'string') return part
      if ('value' in part) return values[part.value]
      const element = elements[part.element]
      return element ? cloneElement(element, undefined, ...build(part.parts)) : build(part.parts)
    })
  return createElement(Fragment, null, ...build(parse(t(text))))
}

/** The picked language for dates and numbers; the browser's own until one is picked. */
export function pageLocale(): string | undefined {
  const lang = typeof document === 'undefined' ? '' : document.documentElement.lang
  return lang && lang !== 'en' ? lang : undefined
}
