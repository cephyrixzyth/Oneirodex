import { useCallback, useEffect, useState } from 'react'

import { useLocation } from 'react-router-dom'

import { ADMIN_NAV, findHubLink, railDestinations, type AdminNavSection } from './navConfig'
import { RailIcon } from './railIcons'
import { showToast, signOut } from '@oneirodex/ui'
import { AdminLink } from './AdminLink'
import { useLibrarySummary } from './libraries/useLibrarySummary'

// v2: the regrouped sections (2026-12). A new key so every operator starts
// with only the section they are in unfolded, instead of seven open sections.
const COLLAPSED_SECTIONS_KEY = 'od.admin.rail.collapsedSections.v2'

/**
 * Which admin LHN sections the operator has folded away.
 *
 * Defaults to every section that has hub links *except* the active one, so the
 * rail opens focused on where you are. After the first visit, the set is
 * whatever the operator last chose — folding must stick across pages.
 */
function useCollapsedSections(activeSectionId: string | null) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      const raw = window.localStorage.getItem(COLLAPSED_SECTIONS_KEY)
      if (raw) return new Set(JSON.parse(raw))
    } catch {
      // Preference only.
    }
    const initial = new Set<string>()
    for (const link of ADMIN_NAV) {
      if (!railDestinations(link.id).length) continue
      if (link.id === activeSectionId) continue
      initial.add(link.id)
    }
    return initial
  })

  useEffect(() => {
    try {
      window.localStorage.setItem(COLLAPSED_SECTIONS_KEY, JSON.stringify([...collapsed]))
    } catch {
      // Preference only — the rail works either way.
    }
  }, [collapsed])

  // Opening a section's page expands that section once, without re-folding
  // others the operator already opened.
  useEffect(() => {
    if (!activeSectionId) return
    setCollapsed((previous) => {
      if (!previous.has(activeSectionId)) return previous
      const next = new Set(previous)
      next.delete(activeSectionId)
      return next
    })
  }, [activeSectionId])

  const toggle = useCallback((id: string) => {
    setCollapsed((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  return [collapsed, toggle] as const
}

/**
 * Left navigation rail for the admin shell.
 *
 * Every section works like Users always has: a muted `.od-rail__group-toggle`
 * heading (caret + label) that folds its pages away, and icon-led page rows
 * underneath. The whole rail still collapses to icons from the top bar; there
 * each section is one icon that goes to its first page.
 */
export function AdminSideRail({
  railState = 'expanded',
  isMobile = false,
  onCloseDrawer,
}: {
  railState?: string
  isMobile?: boolean
  onCloseDrawer?: () => void
}) {
  const { pathname, search } = useLocation()
  const iconOnly = railState === 'collapsed'
  const here = findHubLink(pathname, search)
  const ownedSection = here?.sectionId || null
  const [collapsedSections, toggleSection] = useCollapsedSections(ownedSection)
  // Folders waiting for review and scans running, on the Libraries rows. Only
  // loaded while that section is open; a failed load just hides the counts.
  const summary = useLibrarySummary(!iconOnly && !collapsedSections.has('libraries'))
  const badgeFor = (label: string) => {
    const [count, tone, what] =
      label === 'Unmatched'
        ? [summary.review, 'warn', 'waiting for review']
        : label === 'Activity'
          ? [summary.active, 'info', 'scans running']
          : [0, '', '']
    if (!count) return null
    return (
      <span className={`od-rail__badge od-library-tab-badge od-library-tab-badge--${tone}`}>
        {count}
        <span className="visually-hidden"> {what}</span>
      </span>
    )
  }

  function sectionLink(section: AdminNavSection, active: boolean) {
    return (
      <li key={section.id}>
        <AdminLink
          className={active ? 'od-rail__link is-active' : 'od-rail__link'}
          to={section.path}
          data-rail-item={section.id}
          onClick={onCloseDrawer}
          title={iconOnly ? section.label : undefined}
          aria-current={active ? 'page' : undefined}
        >
          <span className="od-rail__icon" aria-hidden="true">
            <RailIcon name={section.icon} />
          </span>
          <span className="od-rail__label">{section.label}</span>
        </AdminLink>
      </li>
    )
  }

  return (
    <div
      className="od-rail"
      role={isMobile && railState === 'open' ? 'dialog' : undefined}
      aria-label={isMobile && railState === 'open' ? 'Admin navigation' : undefined}
      aria-modal={isMobile && railState === 'open' ? true : undefined}
      aria-hidden={isMobile && railState !== 'open' ? true : undefined}
      inert={isMobile && railState !== 'open'}
      tabIndex={-1}
    >
      <button type="button" className="od-rail__close" onClick={onCloseDrawer}>
        Close
      </button>
      <AdminLink
        className="od-rail__brand od-rail__brand--mark-only"
        to="/admin/dashboard"
        onClick={onCloseDrawer}
      >
        <span className="od-rail__mark od-brand-mark" aria-hidden="true" />
        <span className="od-rail__brand-text">Oneirodex Admin</span>
      </AdminLink>

      <nav id="od-primary-navigation" className="od-rail__nav" aria-label="Admin">
        {ADMIN_NAV.map((section) => {
          const active = section.id === ownedSection
          const pages = railDestinations(section.id)

          // Icon-only rail: one icon per section.
          if (iconOnly || !pages.length) {
            return (
              <ul key={section.id} className="od-rail__group od-rail__list">
                {sectionLink(section, active)}
              </ul>
            )
          }

          const folded = collapsedSections.has(section.id)
          return (
            <ul key={section.id} className="od-rail__group od-rail__list">
              <li className="od-rail__group-label">
                <button
                  type="button"
                  className="od-rail__group-toggle"
                  aria-expanded={!folded}
                  onClick={() => toggleSection(section.id)}
                >
                  <span className="od-rail__group-caret" aria-hidden="true" />
                  <span>{section.label}</span>
                </button>
              </li>
              {folded
                ? null
                : pages.map((page) => {
                    const pageActive = here?.link === page
                    return (
                      <li key={`${section.id}:${page.href}`}>
                        <AdminLink
                          className={
                            pageActive
                              ? 'od-rail__link od-rail__link--sub is-active'
                              : 'od-rail__link od-rail__link--sub'
                          }
                          to={page.href}
                          data-rail-item={page.icon}
                          onClick={onCloseDrawer}
                          aria-current={pageActive ? 'page' : undefined}
                        >
                          <span className="od-rail__icon" aria-hidden="true">
                            <RailIcon name={page.icon} />
                          </span>
                          <span className="od-rail__label">{page.label}</span>
                          {section.id === 'libraries' ? badgeFor(page.label) : null}
                        </AdminLink>
                      </li>
                    )
                  })}
            </ul>
          )
        })}

        <ul className="od-rail__group od-rail__list">
          <li>
            <AdminLink
              className={`od-rail__link${pathname === '/admin/help' ? ' is-active' : ''}`}
              to="/admin/help"
              data-rail-item="help"
              title={iconOnly ? 'Admin help' : undefined}
              aria-current={pathname === '/admin/help' ? 'page' : undefined}
              onClick={onCloseDrawer}
            >
              <span className="od-rail__icon" aria-hidden="true">
                <RailIcon name="help" />
              </span>
              <span className="od-rail__label">Admin help</span>
            </AdminLink>
          </li>
        </ul>
        <ul className="od-rail__group od-rail__list">
          <li className="od-rail__group-label" aria-hidden="true">
            Member
          </li>
          <li>
            <a
              className="od-rail__link"
              data-rail-item="library"
              href="/library"
              title={iconOnly ? 'Library' : undefined}
            >
              <span className="od-rail__icon" aria-hidden="true">
                <RailIcon name="library" />
              </span>
              <span className="od-rail__label">Library</span>
            </a>
          </li>
          <li>
            <button
              type="button"
              className="od-rail__link"
              data-rail-item="logout"
              data-action="logout"
              title={iconOnly ? 'Log out' : undefined}
              onClick={() => {
                void signOut()
                  .then(() => window.location.assign('/login'))
                  .catch(() => showToast('Could not log out. Please try again.', 'error'))
              }}
            >
              <span className="od-rail__icon" aria-hidden="true">
                <RailIcon name="logout" />
              </span>
              <span className="od-rail__label">Log out</span>
            </button>
          </li>
        </ul>
      </nav>
    </div>
  )
}

export default AdminSideRail
