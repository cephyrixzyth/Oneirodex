import type { ReactNode } from 'react'

/**
 * Enough Markdown for a walkthrough: headings, lists, quotes, code, rules,
 * tables left as text, and inline bold, italic, code and links. Everything
 * becomes React elements, so nothing in a file can run as HTML.
 */

const INLINE = /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*[^*\s][^*]*\*|\[[^\]]+\]\([^)\s]+\))/

function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((part, index) => {
    if (index % 2 === 0) return part
    const key = `${index}`
    if (part.startsWith('`')) return <code key={key}>{part.slice(1, -1)}</code>
    if (part.startsWith('**') || part.startsWith('__'))
      return <strong key={key}>{part.slice(2, -2)}</strong>
    if (part.startsWith('*')) return <em key={key}>{part.slice(1, -1)}</em>
    const [, label, target] = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part) ?? []
    // Only web links go anywhere; a relative one points at a file that was not kept.
    return /^https?:\/\//i.test(target ?? '') ? (
      <a key={key} href={target} target="_blank" rel="noreferrer">
        {label}
      </a>
    ) : (
      label
    )
  })
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*$/
const ITEM = /^\s*(?:[-*+]|(\d+)[.)])\s+(.*)$/
const RULE = /^\s*([-*_])(?:\s*\1){2,}\s*$/

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let at = 0
  while (at < lines.length) {
    const line = lines[at]
    const key = `${at}`
    const heading = HEADING.exec(line)
    if (!line.trim()) {
      at += 1
    } else if (/^\s*```/.test(line)) {
      const code: string[] = []
      for (at += 1; at < lines.length && !/^\s*```/.test(lines[at]); at += 1) code.push(lines[at])
      at += 1
      blocks.push(<pre key={key}>{code.join('\n')}</pre>)
    } else if (heading) {
      // The page has its own h1 and h2, so a file's headings start at h3.
      const Tag = `h${Math.min(6, heading[1].length + 2)}` as 'h3'
      blocks.push(<Tag key={key}>{inline(heading[2])}</Tag>)
      at += 1
    } else if (RULE.test(line)) {
      blocks.push(<hr key={key} />)
      at += 1
    } else if (ITEM.test(line)) {
      const ordered = Boolean(ITEM.exec(line)?.[1])
      const start = Number(ITEM.exec(line)?.[1] ?? 1)
      const items: string[] = []
      while (at < lines.length && lines[at].trim()) {
        const item = ITEM.exec(lines[at])
        if (item) items.push(item[2])
        else items[items.length - 1] += ` ${lines[at].trim()}`
        at += 1
      }
      const rows = items.map((item, index) => <li key={`${key}-${index}`}>{inline(item)}</li>)
      blocks.push(
        ordered ? (
          <ol key={key} start={start}>
            {rows}
          </ol>
        ) : (
          <ul key={key}>{rows}</ul>
        ),
      )
    } else if (line.trimStart().startsWith('|')) {
      const rows: string[] = []
      for (; at < lines.length && lines[at].trimStart().startsWith('|'); at += 1)
        rows.push(lines[at])
      blocks.push(<pre key={key}>{rows.join('\n')}</pre>)
    } else {
      const quote = line.startsWith('>')
      const words: string[] = []
      while (
        at < lines.length &&
        lines[at].trim() &&
        lines[at].startsWith('>') === quote &&
        !HEADING.test(lines[at]) &&
        !ITEM.test(lines[at]) &&
        !/^\s*```/.test(lines[at])
      ) {
        words.push(quote ? lines[at].replace(/^>\s?/, '') : lines[at])
        at += 1
      }
      const body = inline(words.join(' '))
      blocks.push(quote ? <blockquote key={key}>{body}</blockquote> : <p key={key}>{body}</p>)
    }
  }
  return <>{blocks}</>
}
