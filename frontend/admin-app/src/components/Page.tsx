import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'

import { AdminPageActions } from './AdminPageActions'
import { PANEL_SUMMARIES, type PanelChip } from './panelSummaries'

/**
 * True inside a StackedPage. A Page rendered there becomes one titled panel of
 * the combined page: its title is an h2 in the page body, and it leaves the top
 * bar title and the document title to the combined page.
 */
const EmbeddedPageContext = createContext(false)

/**
 * True inside a folding panel, whose header already names it: the embedded
 * Page keeps its title for assistive technology but does not draw it again.
 */
const FoldedPanelContext = createContext(false)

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
  const folded = useContext(FoldedPanelContext)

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
            <h2 className={folded ? 'visually-hidden' : 'od-admin-page__stacked-title'}>{title}</h2>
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
 * The pages stack as panels — no tabs or sub-menus inside the page — and each
 * panel folds to a one-line header that shows its current state, so a long
 * page reads as one screen of headers (scroll fix, variation 1). One panel is
 * open at a time; the page remembers which, and an old URL opens its own.
 */
export function StackedPage({
  title,
  lede,
  panels,
  focus,
}: {
  title: string
  lede?: ReactNode
  panels: StackedPanel[]
  /** Panel to open on arrival — set when an old URL opened this page. */
  focus?: string
}) {
  if (panels.length < 2) {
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
  return <FoldedStack title={title} lede={lede} panels={panels} focus={focus} />
}

export interface StackedPanel {
  id: string
  element: ReactNode
  /** Header text; falls back to the id. */
  label?: string
}

const OPEN_KEY = 'od-admin-open-panel:'

function rememberedPanel(title: string) {
  try {
    return window.localStorage.getItem(OPEN_KEY + title) || ''
  } catch {
    return ''
  }
}

function rememberPanel(title: string, id: string) {
  try {
    window.localStorage.setItem(OPEN_KEY + title, id)
  } catch {
    // Private mode or blocked storage: the page still works, it just forgets.
  }
}

function FoldedStack({
  title,
  lede,
  panels,
  focus,
}: {
  title: string
  lede?: ReactNode
  panels: StackedPanel[]
  focus?: string
}) {
  const ids = panels.map((panel) => panel.id)
  const initial = () => {
    if (focus && ids.includes(focus)) return focus
    const saved = rememberedPanel(title)
    // An empty string is a remembered "all closed".
    if (saved === '-') return ''
    return ids.includes(saved) ? saved : ids[0]
  }
  const [open, setOpen] = useState<string>(initial)
  // Panels stay mounted once opened, so a half-typed form survives a fold.
  const [mounted, setMounted] = useState<Set<string>>(() => new Set([open].filter(Boolean)))

  function show(id: string, scroll = false) {
    setOpen(id)
    rememberPanel(title, id || '-')
    if (id) setMounted((prev) => (prev.has(id) ? prev : new Set(prev).add(id)))
    if (id && scroll) {
      window.requestAnimationFrame(() => {
        const target = document.getElementById(stackedPanelId(id))
        if (typeof target?.scrollIntoView === 'function') target.scrollIntoView({ block: 'start' })
      })
    }
  }

  // Following an old URL or a search result to another panel opens it.
  const lastFocus = useRef(focus)
  useEffect(() => {
    if (focus === lastFocus.current) return
    lastFocus.current = focus
    if (focus && ids.includes(focus)) show(focus, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus])
  useEffect(() => {
    if (focus && focus === open && focus !== ids[0]) show(focus, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <Page title={title} lede={lede} className="od-stacked-page od-stacked-page--folded">
      <EmbeddedPageContext.Provider value={true}>
        <FoldedPanelContext.Provider value={true}>
          {panels.map((panel) => {
            const isOpen = open === panel.id
            const bodyId = `${stackedPanelId(panel.id)}-body`
            return (
              <section
                key={panel.id}
                id={stackedPanelId(panel.id)}
                className={`od-fold${isOpen ? ' is-open' : ''}`}
              >
                <h2 className="od-fold__heading">
                  <button
                    type="button"
                    className="od-fold__toggle"
                    aria-expanded={isOpen}
                    aria-controls={bodyId}
                    onClick={() => show(isOpen ? '' : panel.id)}
                  >
                    <span className="od-fold__caret" aria-hidden="true" />
                    <span className="od-fold__label">{panel.label || panel.id}</span>
                    <PanelChips id={panel.id} />
                    <span className="od-fold__blurb">{PANEL_SUMMARIES[panel.id]?.blurb}</span>
                  </button>
                </h2>
                <div id={bodyId} className="od-fold__body" hidden={!isOpen}>
                  {mounted.has(panel.id) || isOpen ? panel.element : null}
                </div>
              </section>
            )
          })}
        </FoldedPanelContext.Provider>
      </EmbeddedPageContext.Provider>
    </Page>
  )
}

/** The state chips on a folded header; nothing while loading or on error. */
function PanelChips({ id }: { id: string }) {
  const [chips, setChips] = useState<PanelChip[]>([])
  useEffect(() => {
    const load = PANEL_SUMMARIES[id]?.load
    if (!load) return undefined
    const controller = new AbortController()
    load(controller.signal)
      .then((next) => {
        if (!controller.signal.aborted) setChips(next.filter((chip) => chip?.text))
      })
      .catch(() => {
        if (!controller.signal.aborted) setChips([])
      })
    return () => controller.abort()
  }, [id])
  if (!chips.length) return null
  return (
    <span className="od-fold__chips">
      {chips.map((chip) => (
        <span
          key={chip.text}
          className={`od-fold__chip${chip.tone ? ` od-fold__chip--${chip.tone}` : ''}`}
        >
          {chip.text}
        </span>
      ))}
    </span>
  )
}
