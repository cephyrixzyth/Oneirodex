import { useEffect, useState } from 'react'
import './LoadingTrivia.css'

/**
 * One line of gaming trivia, a secret or an inside joke under a loading
 * screen, so a wait reads like a console boot screen instead of a blank
 * "Loading…". The lines live in `lines/*.ts` (thousands of them) and load as
 * their own chunk the first time a loader shows, so they never weigh down the
 * first paint. A long wait moves on to a new line every `rotateMs`.
 */

let cache: readonly string[] | null = null
let pending: Promise<readonly string[]> | null = null

/** Every line, loaded once per page. */
export function loadLoadingTrivia(): Promise<readonly string[]> {
  if (cache) return Promise.resolve(cache)
  pending ??= import('./lines/index.js').then((module) => {
    cache = module.LOADING_TRIVIA
    return cache
  })
  return pending
}

function pick(lines: readonly string[], previous?: string): string {
  if (!lines.length) return ''
  if (lines.length === 1) return lines[0]
  let next = previous
  while (next === previous) next = lines[Math.floor(Math.random() * lines.length)]
  return next as string
}

export function LoadingTrivia({
  rotateMs = 8000,
  className,
}: {
  rotateMs?: number
  className?: string
}) {
  const [line, setLine] = useState(() => (cache ? pick(cache) : ''))

  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setInterval> | undefined
    void loadLoadingTrivia()
      .then((lines) => {
        if (!alive) return
        setLine((current) => current || pick(lines))
        if (rotateMs > 0)
          timer = setInterval(() => setLine((current) => pick(lines, current)), rotateMs)
      })
      .catch(() => {
        // Decoration only: a failed chunk load leaves the plain loader.
      })
    return () => {
      alive = false
      if (timer) clearInterval(timer)
    }
  }, [rotateMs])

  if (!line) return null
  // aria-live="off": the loader around this is a live region, and a screen
  // reader should hear "Loading", not a new trivia line every few seconds.
  return (
    <p className={`od-loading-trivia${className ? ` ${className}` : ''}`} aria-live="off">
      <span className="od-loading-trivia__label">Did you know?</span>
      <span className="od-loading-trivia__line">{line}</span>
    </p>
  )
}
