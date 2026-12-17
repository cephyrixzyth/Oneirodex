import { Button, isChunkLoadError } from '@oneirodex/ui'
import { OneiTonight } from '../onei/OneiScene'
import './OneiErrorSlide.css'

export type ErrorKind = 'stale-build' | 'offline' | 'not-found' | 'page'

interface ErrorCopy {
  label: string
  title: string
  why: string
  next: string
}

/** Plain-language copy for each kind of failure: what happened, and why. */
export const ERROR_COPY: Record<ErrorKind, ErrorCopy> = {
  'stale-build': {
    label: 'Out-of-date page files',
    title: 'This page didn’t finish downloading',
    why: 'Oneirodex was updated on the server while this browser still had the previous version saved. The page you opened only exists in the new version, so the old copy couldn’t find it.',
    next: 'Reload to fetch the current version. Nothing in your library was changed.',
  },
  offline: {
    label: 'Server unreachable',
    title: 'Can’t reach the Oneirodex server',
    why: 'This device lost its connection to the server, or the server is restarting (for example after an update).',
    next: 'Check the connection and reload in a moment.',
  },
  'not-found': {
    label: 'Page not found',
    title: 'There’s no page at this address',
    why: 'The address doesn’t match any page in Oneirodex. It may be an old bookmark, a link to something that was removed, or a typo.',
    next: 'Head back to your library, or pick a page from the menu.',
  },
  page: {
    label: 'Page error',
    title: 'This page ran into a problem',
    why: 'Something in the page failed while it was being drawn. Your games, saves and settings are not affected.',
    next: 'Reload to try again. If it keeps happening, send a note from Report issue so it can be fixed.',
  },
}

export function errorKindOf(error: unknown): ErrorKind {
  if (isChunkLoadError(error)) return 'stale-build'
  const offline = typeof navigator !== 'undefined' && navigator.onLine === false
  const message = error instanceof Error ? error.message : String(error ?? '')
  if (offline || /^(?:Failed to fetch|NetworkError|Load failed)/i.test(message)) return 'offline'
  return 'page'
}

/**
 * An error shown as an Onei story slide: tonight's scene, then what went wrong
 * and why, in words a member can act on. Never shows the raw error text.
 */
export function OneiErrorSlide({
  kind,
  onReload,
  fullPage = false,
}: {
  kind: ErrorKind
  onReload?: () => void
  fullPage?: boolean
}) {
  const copy = ERROR_COPY[kind]
  return (
    <section
      className={['od-error-slide', fullPage ? 'od-error-slide--full' : null]
        .filter(Boolean)
        .join(' ')}
      role="alert"
      aria-labelledby="od-error-slide-title"
      data-error-kind={kind}
    >
      <OneiTonight className="od-error-slide__scene" />
      <div className="od-error-slide__text">
        <p className="od-error-slide__label">{copy.label}</p>
        <h1 id="od-error-slide-title">{copy.title}</h1>
        <p className="od-error-slide__why">
          <strong>Why: </strong>
          {copy.why}
        </p>
        <p className="od-error-slide__next">{copy.next}</p>
        <div className="od-error-slide__actions">
          {kind !== 'not-found' ? (
            <Button
              type="button"
              variant="primary"
              onClick={onReload ?? (() => window.location.reload())}
            >
              Reload
            </Button>
          ) : null}
          <a className={`od-btn ${kind === 'not-found' ? 'od-btn--primary' : ''}`} href="/library">
            Go to Library
          </a>
        </div>
      </div>
    </section>
  )
}
