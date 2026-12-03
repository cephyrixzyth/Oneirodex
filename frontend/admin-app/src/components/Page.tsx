import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'

import { AdminPageActions } from './AdminPageActions'

/**
 * True inside a StackedPage. A Page rendered there becomes one titled panel of
 * the combined page: its title is an h2 in the page body, and it leaves the top
 * bar title and the document title to the combined page.
 */
const EmbeddedPageContext = createContext(false)

/** The `id` a stacked panel gets, so old URLs can scroll straight to it. */
export function stackedPanelId(id: string) {
  return `panel-${id}`
}

export function useAdminDocumentTitle(pageTitle: string) {
  const embedded = useContext(EmbeddedPageContext)
  useEffect(() => {
    if (embedded) return
    const previousTitle = document.title
    document.title = `${pageTitle} · Oneirodex Admin`
    return () => {
      document.title = previousTitle
    }
  }, [embedded, pageTitle])
}

/**
 * The one admin page shell: `od-admin-page` with the title and lede. Pages used
 * to hand-roll this div + h1 + paragraph (nine of them still did), which is how
 * they drifted apart. A page-specific class goes in `className`.
 */
export function Page({
  title,
  documentTitle,
  lede,
  actions,
  className,
  children,
}: {
  title: ReactNode
  documentTitle?: string
  /** Kept for callers; every page title is now visually hidden in favour of the top bar. */
  visuallyHiddenTitle?: boolean
  lede?: ReactNode
  actions?: ReactNode
  className?: string
  children?: ReactNode
}) {
  const headingRef = useRef<HTMLHeadingElement>(null)
  const embedded = useContext(EmbeddedPageContext)

  useEffect(() => {
    if (embedded) return
    const previousTitle = document.title
    const heading = documentTitle?.trim() || headingRef.current?.textContent?.trim()
    if (heading) document.title = `${heading} · Oneirodex Admin`
    return () => {
      document.title = previousTitle
    }
  }, [embedded, title, documentTitle])

  if (embedded) {
    return (
      <section
        className={
          className
            ? `od-admin-page od-admin-page--stacked ${className}`
            : 'od-admin-page od-admin-page--stacked'
        }
      >
        <header className="od-admin-page__heading">
          <div>
            <h2 className="od-admin-page__stacked-title">{title}</h2>
            {lede ? <p className="od-admin-lede">{lede}</p> : null}
          </div>
          {actions ? <div className="od-admin-page__actions">{actions}</div> : null}
        </header>
        {children}
      </section>
    )
  }

  return (
    <div className={className ? `od-admin-page ${className}` : 'od-admin-page'}>
      {/* The page's visible name lives in the top bar: the active section tab
          when the bar has one, otherwise this title beside the rail toggle.
          The in-page h1 stays for assistive technology and the document title
          but is not drawn a second time as a large heading. */}
      <AdminPageActions slot="title" label="Page title">
        <span className="od-topbar__page-title">{title}</span>
      </AdminPageActions>
      <header className="od-admin-page__heading">
        <div>
          <h1 ref={headingRef} className="visually-hidden">
            {title}
          </h1>
          {lede ? <p className="od-admin-lede">{lede}</p> : null}
        </div>
        {actions ? <div className="od-admin-page__actions">{actions}</div> : null}
      </header>
      {children}
    </div>
  )
}

/**
 * One rail destination built from several former pages (admin regroup V1).
 * The pages stack as titled panels — no tabs or sub-menus inside the page — and
 * each panel keeps an anchor so an old URL can land on it.
 */
export function StackedPage({
  title,
  lede,
  panels,
  focus,
}: {
  title: string
  lede?: ReactNode
  panels: Array<{ id: string; element: ReactNode }>
  /** Panel to scroll to on arrival — set when an old URL opened this page. */
  focus?: string
}) {
  const firstId = panels[0]?.id
  useEffect(() => {
    if (!focus || focus === firstId) return
    // Panels above the target load their data after mount and grow, which
    // would push the target out of view. Keep it pinned while the page settles
    // (about two seconds), unless the reader starts scrolling first.
    let pinned = true
    const pin = () => {
      const target = document.getElementById(stackedPanelId(focus))
      if (pinned && typeof target?.scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'start' })
      }
    }
    const release = () => {
      pinned = false
    }
    const frame = window.requestAnimationFrame(pin)
    const observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => pin()) : undefined
    const root = document.getElementById(stackedPanelId(focus))?.parentElement
    if (observer && root) observer.observe(root)
    const stop = window.setTimeout(() => {
      release()
      observer?.disconnect()
    }, 2000)
    const events = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const
    events.forEach((name) => window.addEventListener(name, release, { passive: true }))
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(stop)
      observer?.disconnect()
      events.forEach((name) => window.removeEventListener(name, release))
    }
  }, [focus, firstId])

  return (
    <Page title={title} lede={lede} className="od-stacked-page">
      <EmbeddedPageContext.Provider value={true}>
        {panels.map((panel) => (
          <div key={panel.id} id={stackedPanelId(panel.id)} className="od-stacked-page__panel">
            {panel.element}
          </div>
        ))}
      </EmbeddedPageContext.Provider>
    </Page>
  )
}
