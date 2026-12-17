import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'

import { AdminSideRail } from './AdminSideRail'
import { AdminTopNav } from './AdminTopNav'
import { ADMIN_NAV, HUB_LINKS } from './navConfig'

const COLLAPSED_SECTIONS_KEY = 'od.admin.rail.collapsedSections.v2'

function resetCollapsedSections() {
  try {
    window.localStorage.removeItem(COLLAPSED_SECTIONS_KEY)
  } catch {
    const store = new Map()
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: any) => (store.has(key) ? store.get(key) : null),
        setItem: (key: any, value: any) => {
          store.set(key, String(value))
        },
        removeItem: (key: any) => {
          store.delete(key)
        },
        clear: () => {
          store.clear()
        },
      },
    })
  }
}

beforeEach(() => {
  resetCollapsedSections()
})

/**
 * Rewritten for the rail chrome (GT-B2).
 *
 * The previous version of this file asserted the two-bar structure: a brand
 * block, seven section links and a breadcrumb strip, all in bar one. Those
 * assertions were correct for UIR-1 and are wrong now by design — brand and
 * destinations moved to the rail, and the top bar was reduced to page scope.
 *
 * The claims worth carrying over are behavioural, not structural: the ways out
 * of admin still exist, the active section is still marked, and nothing is
 * offered twice. They are asserted here against whichever component now owns
 * them.
 */

function renderTopBar({
  at = '/admin/ops',
  onToggleRail = () => {},
  railState,
}: { at?: string; onToggleRail?: () => void; railState?: string } = {}) {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <AdminTopNav onToggleRail={onToggleRail} railState={railState} />
    </MemoryRouter>,
  )
}

function renderRail({
  at = '/admin/ops',
  railState = 'expanded',
  onCloseDrawer,
}: { at?: string; railState?: string; onCloseDrawer?: () => void } = {}) {
  return render(
    <MemoryRouter initialEntries={[at]}>
      <AdminSideRail railState={railState} onCloseDrawer={onCloseDrawer} />
    </MemoryRouter>,
  )
}

test('the rail toggle reports whether the rail is showing', () => {
  // The rail has three states and this one button drives all of them. Testing
  // `=== 'open'` — the mobile drawer state — left aria-expanded permanently
  // false on desktop, so a screen reader was told the rail was collapsed while
  // it sat there expanded with its labels showing. Shown is 'open' or
  // 'expanded'; 'collapsed' is the only state that is not.
  for (const [railState, expected] of [
    ['expanded', 'true'],
    ['open', 'true'],
    ['collapsed', 'false'],
  ]) {
    const { unmount } = renderTopBar({ railState })
    expect(screen.getByRole('button', { name: 'Toggle navigation' })).toHaveAttribute(
      'aria-expanded',
      expected,
    )
    unmount()
  }
})

test('top bar is page scope only — no brand, no destinations', () => {
  const { container } = renderTopBar()

  expect(container.querySelector('.od-topbar')).toBeTruthy()
  // The retired two-bar markup must not come back.
  expect(container.querySelector('.od-appbar')).toBeNull()
  expect(container.querySelector('.od-admin-topbar')).toBeNull()
  expect(container.querySelector('.od-admin-brand')).toBeNull()

  // None of the seven section destinations may appear in the bar — that
  // duplication is exactly what moving them to the rail removed.
  for (const link of ADMIN_NAV) {
    expect(container.querySelector(`a[href="${link.path}"]`)).toBeNull()
  }
})

test('the tool finder opens the palette from the top bar', () => {
  const open = vi.fn()
  document.addEventListener('od-admin-palette:open', open)
  try {
    renderTopBar()
    fireEvent.click(screen.getByRole('button', { name: 'Find an admin tool' }))
    expect(open).toHaveBeenCalledOnce()
    expect(screen.queryByRole('searchbox')).toBeNull()
  } finally {
    document.removeEventListener('od-admin-palette:open', open)
  }
})

test('the Preferences dialog receives a persistent return-focus target', () => {
  renderTopBar()
  const account = screen.getByRole('button', { name: 'Account menu' })
  fireEvent.click(account)
  const preferences = screen.getByRole('link', { name: 'Preferences' })
  preferences.focus()
  let activeAtOpen: Element | null = null
  window.addEventListener(
    'od:open-preferences',
    () => {
      activeAtOpen = document.activeElement
    },
    { once: true },
  )

  fireEvent.click(preferences)

  expect(activeAtOpen).toBe(account)
  expect(preferences.isConnected).toBe(false)
})

test('the palette hint moved into the account menu, and still opens it', () => {
  const onOpen = vi.fn()
  document.addEventListener('od-admin-palette:open', onOpen)

  renderTopBar()
  // fireEvent, not .click(): the menu is React state, and a raw DOM click is
  // not wrapped in act(), so the panel never renders before the next query.
  fireEvent.click(screen.getByRole('button', { name: 'Account menu' }))

  const hint = screen.getByRole('button', { name: /search everything/i })
  expect(hint).toBeInTheDocument()
  fireEvent.click(hint)
  expect(onOpen).toHaveBeenCalledTimes(1)

  document.removeEventListener('od-admin-palette:open', onOpen)
})

test('the section label appears only when the rail is collapsed', () => {
  // An expanded rail already names the active section a few pixels to the left,
  // so the bar repeating it is a second answer to a question nothing asked.
  // Same rule the member bar follows.
  const expanded = renderTopBar({ railState: 'expanded' })
  expect(expanded.container.querySelector('.od-topbar__section')).toBeNull()
  expanded.unmount()

  const collapsed = renderTopBar({ railState: 'collapsed' })
  expect(collapsed.container.querySelector('.od-topbar__section')).toBeTruthy()
})

test('dashboard section label is Dashboard (no product prefix)', () => {
  const { container } = renderTopBar({
    at: '/admin/dashboard',
    railState: 'collapsed',
  })
  const section = container.querySelector('.od-topbar__section')
  expect(section).toHaveTextContent('Dashboard')
  expect(section!.textContent).not.toMatch(/Oneirodex/i)
  expect(section).not.toHaveTextContent('HOME')
  expect(section).not.toHaveTextContent('Home')
})

test('collapsed section label uses the rail section names, never old "home" labels', () => {
  for (const [at, label] of [
    ['/admin/users', 'Members'],
    ['/admin/new_server_settings', 'System'],
    ['/admin/igdb_settings', 'Connections'],
    ['/admin/statistics', 'Dashboard'],
  ]) {
    const { container, unmount } = renderTopBar({ at, railState: 'collapsed' })
    const section = container.querySelector('.od-topbar__section')
    expect(section).toHaveTextContent(label)
    expect(section!.textContent).not.toMatch(/home/i)
    unmount()
  }
})

test('the bar CSS hides the section label whenever the page sets its own title', () => {
  // One title in the bar: the collapsed-rail label is only a fallback.
  const css = readFileSync(resolve(__dirname, 'AdminTopNav.css'), 'utf8')
  expect(css).toMatch(
    /\.od-topbar__start:has\(> \.od-topbar__title-slot:not\(:empty\)\) > \.od-topbar__section\s*\{\s*display: none;/,
  )
})

test('top bar exposes the rail toggle and wires it up', async () => {
  const onToggleRail = vi.fn()
  renderTopBar({ onToggleRail })

  const toggle = screen.getByRole('button', { name: /toggle navigation/i })
  toggle.click()

  expect(onToggleRail).toHaveBeenCalledTimes(1)
})

test('every rail section folds like Users: a caret heading over its pages', () => {
  renderRail()
  for (const section of ADMIN_NAV) {
    const heading = screen.getByRole('button', { name: section.label })
    expect(heading).toHaveClass('od-rail__group-toggle')
    expect(heading.querySelector('.od-rail__icon')).toBeNull()
  }
})

test('rail opens only the section you are in, and marks the page', () => {
  const { container } = renderRail({ at: '/admin/ops' })

  expect(screen.getByRole('button', { name: 'Dashboard' })).toHaveAttribute('aria-expanded', 'true')
  expect(screen.getByRole('button', { name: 'Libraries' })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  expect(screen.getByRole('link', { name: 'Health' })).toHaveClass('is-active')
  for (const page of HUB_LINKS.dashboard) {
    expect(container.querySelector(`a[href="${page.href}"]`)).toBeTruthy()
  }
  expect(container.querySelector('a[href="/admin/users"]')).toBeNull()
})

test('a folded section can be opened and folded again', () => {
  const { container } = renderRail({ at: '/admin/ops' })
  const members = screen.getByRole('button', { name: 'Members' })
  fireEvent.click(members)
  expect(members).toHaveAttribute('aria-expanded', 'true')
  expect(container.querySelector('a[href="/admin/users"]')).toBeTruthy()
  fireEvent.click(members)
  expect(members).toHaveAttribute('aria-expanded', 'false')
  expect(container.querySelector('a[href="/admin/users"]')).toBeNull()
})

test('an old URL lights the row that now holds it', () => {
  for (const [at, row] of [
    ['/admin/extensions', 'Rules'],
    ['/scan_management?active_tab=manual', 'Unmatched'],
    ['/admin/whitelist', 'Access'],
    ['/admin/art_studio', 'Cover Art Studio'],
    ['/admin/smtp_settings', 'Mail & SSO'],
  ]) {
    const { unmount } = renderRail({ at })
    expect(screen.getByRole('link', { name: row }), at).toHaveClass('is-active')
    unmount()
  }
})

test('the collapsed rail shows one icon link per section', () => {
  const { container } = renderRail({ at: '/admin/users', railState: 'collapsed' })
  expect(container.querySelectorAll('.od-rail__group-toggle')).toHaveLength(0)
  for (const section of ADMIN_NAV) {
    expect(container.querySelector(`a[href="${section.path}"]`), section.id).toBeTruthy()
  }
  expect(container.querySelector('a[href="/admin/users"]')).toHaveClass('is-active')
})

test('rail sub-links carry an icon like the member rail', () => {
  const { container } = renderRail({ at: '/admin/ops' })
  const sub = container.querySelector('.od-rail__link--sub')
  expect(sub).toBeTruthy()
  expect(sub!.querySelector('.od-rail__icon svg')).not.toBeNull()
})

test('the ways out of admin survive, and live in exactly one place', () => {
  const rail = renderRail()
  expect(screen.getByRole('link', { name: 'Library' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument()
  rail.unmount()

  // They were briefly in both the rail and the bar during the migration.
  const { container } = renderTopBar()
  expect(container.querySelector('a[href="/library"]')).toBeNull()
  expect(container.querySelector('a[href="/logout"]')).toBeNull()
})

test('the rail brand is the mark only', () => {
  const { container } = renderRail()
  const brand = container.querySelector('.od-rail__brand')
  expect(brand).toHaveClass('od-rail__brand--mark-only')
  expect(brand!.querySelector('.od-rail__brand-role')).toBeNull()
})

test('the rail brand closes the mobile drawer when navigating home', () => {
  const onCloseDrawer = vi.fn()
  renderRail({ at: '/admin/ops', railState: 'open', onCloseDrawer })

  const logo = screen.getByRole('link', { name: 'Oneirodex Admin' })
  expect(logo).toHaveAttribute('href', '/discover')
  logo.addEventListener('click', (event) => event.preventDefault(), { once: true })
  fireEvent.click(logo)

  expect(onCloseDrawer).toHaveBeenCalledOnce()
})

test('collapsed rail keeps accessible names', () => {
  renderRail({ at: '/admin/ops', railState: 'collapsed' })
  expect(screen.getByRole('link', { name: 'System' })).toBeInTheDocument()
})

test('account disclosure is a dropdown group, not a horizontal strip', () => {
  const { container } = renderTopBar()
  fireEvent.click(screen.getByRole('button', { name: 'Account menu' }))
  const panel = container.querySelector('.od-topnav__dropdown-panel')
  expect(panel).toBeTruthy()
  expect(panel!.getAttribute('role')).toBe('group')
  expect(panel!.querySelectorAll('[role="menuitem"]').length).toBe(0)
  expect(panel!.querySelectorAll('a, button').length).toBeGreaterThan(1)
})
