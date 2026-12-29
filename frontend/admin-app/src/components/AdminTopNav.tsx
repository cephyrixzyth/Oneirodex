import { useEffect, useId, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { useLocation } from 'react-router-dom'

import {
  useTopBarReserve,
  AccountModal,
  PreferencesModalHost,
  openPreferencesModal,
  openWalkthrough,
  railIsShown,
  requestRail,
  type AccountPanelId,
  ActionMenuIcon,
  type ActionMenuIconName,
  tServer,
} from '@oneirodex/ui'
import AdminCommandPalette from './AdminCommandPalette'
import { resolveAdminPage } from './adminSection'
import { ADMIN_NAV, findHubLink } from './navConfig'
import './AdminTopNav.css'

const SECTION_HOME = {
  dashboard: { href: '/admin/dashboard', label: 'Dashboard' },
  libraries: { href: '/libraries', label: 'Libraries home' },
  extensions: { href: '/libraries', label: 'Libraries home' },
  scans: { href: '/scan_management', label: 'Scans home' },
  settings: { href: '/admin/settings', label: 'Settings home' },
  themes: { href: '/admin/themes', label: 'Themes' },
  help: { href: '/admin/help', label: 'Admin help' },
  announcements: { href: '/admin/announcements', label: 'Announcements' },
  support: { href: '/admin/support', label: 'Support' },
  invites: { href: '/admin/invites', label: 'Invites' },
  users: { href: '/admin/users', label: 'Users home' },
  integrations: { href: '/admin/integrations', label: 'Integrations home' },
  system: { href: '/admin/ops', label: 'System home' },
  'system-danger': { href: '/admin/system/danger', label: 'Danger zone' },
  content: { href: '/admin/discovery_sections', label: 'Content home' },
  'settings-section': { href: '/admin/settings', label: 'Settings home' },
  generic: { href: '/admin/dashboard', label: 'Dashboard' },
}

/* Identity entries only — exits live on the rail (not duplicated here).
   Preferences opens the shared modal; Profile / tokens / password open the
   shared AccountModal so they stay inside the shell. */
const ACCOUNT_LINKS: {
  id: string
  href: string
  label: string
  modal?: AccountPanelId
  preferences?: boolean
}[] = [
  { id: 'profile', href: '/settings_profile_view', label: 'Profile', modal: 'profile' },
  { id: 'preferences', href: '/settings_panel', label: 'Preferences', preferences: true },
  { id: 'tokens', href: '/tokens', label: 'API tokens', modal: 'tokens' },
  { id: 'password', href: '/settings_password', label: 'Change Password', modal: 'password' },
]

const ACCOUNT_ICONS: Record<string, ActionMenuIconName> = {
  profile: 'user',
  preferences: 'settings',
  tokens: 'key',
  password: 'lock',
  logout: 'logout',
}

function commandPaletteHint() {
  if (typeof navigator === 'undefined') return 'Ctrl+K'
  const platform = navigator.platform || ''
  const uaData = navigator.userAgentData
  const isMac = uaData?.platform === 'macOS' || /Mac|iPhone|iPad|iPod/i.test(platform)
  return isMac ? '⌘K' : 'Ctrl+K'
}

function readAdminIdentity() {
  if (typeof document === 'undefined') return { username: '', avatar: '' }
  const root = document.getElementById('admin-app-root')
  return {
    username: root?.dataset?.username || '',
    avatar: root?.dataset?.avatar || '',
  }
}

/**
 * Bar one for the admin shell, composed like the member bar (GT-B2 · GT-B31).
 */
export function AdminTopNav({
  onToggleRail,
  railState = 'expanded',
  isMobile = false,
}: {
  onToggleRail?: () => void
  railState?: string
  isMobile?: boolean
}) {
  const { pathname, search } = useLocation()
  const section = resolveAdminPage(pathname)
  // Name the section the way the rail does (Dashboard, Libraries, Members …).
  // It is only a fallback: when the page puts its own title in the bar, CSS
  // hides this label so a collapsed rail never shows two titles side by side.
  const railSectionId = findHubLink(pathname, search)?.sectionId
  const sectionLabel = tServer(
    ADMIN_NAV.find(({ id }) => id === railSectionId)?.label ||
      (SECTION_HOME[section as keyof typeof SECTION_HOME] || SECTION_HOME.generic).label,
  )

  const [identity, setIdentity] = useState(readAdminIdentity)
  const [accountOpen, setAccountOpen] = useState(false)
  const [accountModal, setAccountModal] = useState<AccountPanelId | null>(null)
  const accountId = useId()
  const rootRef = useRef<HTMLElement | null>(null)
  useTopBarReserve(rootRef)
  const accountButtonRef = useRef<HTMLButtonElement | null>(null)
  const paletteHint = commandPaletteHint()

  useEffect(() => {
    if (!accountOpen) return undefined
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node | null)) setAccountOpen(false)
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && rootRef.current?.contains(document.activeElement)) {
        event.preventDefault()
        setAccountOpen(false)
        accountButtonRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [accountOpen])

  async function handlePreferencesClick(event: ReactMouseEvent) {
    event.preventDefault()
    // The menu link disappears when the dialog opens. Restore to its persistent trigger.
    accountButtonRef.current?.focus()
    setAccountOpen(false)
    await openPreferencesModal()
  }

  function openAccountModal(panel: AccountPanelId) {
    return (event: ReactMouseEvent) => {
      event.preventDefault()
      setAccountOpen(false)
      setAccountModal(panel)
    }
  }

  return (
    <>
      <header className="od-topbar" ref={rootRef}>
        <div className="od-topbar__start">
          <div className="od-cbtn-group od-topbar__cluster">
            <button
              type="button"
              className="od-cbtn od-topbar__rail-toggle"
              id="od-rail-toggle"
              aria-label="Toggle navigation"
              aria-controls="od-primary-navigation"
              aria-expanded={railIsShown(railState, isMobile)}
              title={isMobile ? undefined : 'Menu labels or icons (Ctrl+\\)'}
              onClick={onToggleRail}
            >
              <span aria-hidden="true">☰</span>
            </button>
          </div>

          {railState === 'collapsed' || railState === 'hidden' ? (
            <span className="od-topbar__section">{sectionLabel}</span>
          ) : null}
          {/* Left title/lede cluster (Ops, etc.) — beside the rail toggle. */}
          <div id="od-admin-topbar-title" className="od-topbar__title-slot" />
        </div>

        <div id="od-admin-topbar-slot" className="od-topbar__page" />

        <div className="od-topbar__actions">
          {/* Trail: Jinja contextbar summary (e.g. “60 libraries · N games”)
              so it lines up with the account control — member ContextBar’s
              trail slot. Page actions (AdminPageActions) stay in the centre. */}
          <div id="od-admin-topbar-trail" className="od-topbar__trail" />
          <button
            type="button"
            className="od-cbtn od-workspace-search"
            aria-label="Find an admin tool"
            onClick={() => document.dispatchEvent(new Event('od-admin-palette:open'))}
          >
            <ActionMenuIcon name="search" />
            <span className="od-workspace-search__label">Find tools</span>
            <kbd className="od-workspace-search__key" aria-hidden="true">
              {paletteHint}
            </kbd>
          </button>
          <div className="od-topnav__dropdown">
            <button
              ref={accountButtonRef}
              type="button"
              className="od-cbtn od-topbar__account"
              aria-expanded={accountOpen}
              aria-controls={accountOpen ? accountId : undefined}
              aria-label="Account menu"
              onClick={() => setAccountOpen((open) => !open)}
            >
              <span className="od-topbar__account-name">{identity.username || 'Account'}</span>
              {identity.avatar ? (
                <img
                  className="od-topbar__account-avatar"
                  src={
                    identity.avatar.startsWith('/') ? identity.avatar : `/static/${identity.avatar}`
                  }
                  alt=""
                  width={22}
                  height={22}
                />
              ) : (
                <span aria-hidden="true">👤</span>
              )}
            </button>
            {accountOpen ? (
              <div
                className="od-topnav__dropdown-panel od-menu-surface"
                id={accountId}
                role="group"
                aria-label="Account actions"
              >
                {identity.username ? (
                  <div className="od-topnav__username">{identity.username}</div>
                ) : null}
                <button
                  type="button"
                  className="od-topnav__palette-hint"
                  onClick={() => {
                    setAccountOpen(false)
                    document.dispatchEvent(new CustomEvent('od-admin-palette:open'))
                  }}
                >
                  <ActionMenuIcon name="search" />
                  Search everything <kbd>{paletteHint}</kbd>
                </button>
                <button
                  type="button"
                  className="od-topnav__palette-hint od-walkthrough-launch"
                  onClick={() => {
                    setAccountOpen(false)
                    // The menu closes with the tour, so focus returns to its button.
                    accountButtonRef.current?.focus()
                    openWalkthrough()
                  }}
                >
                  <ActionMenuIcon name="info" />
                  Take the tour
                </button>
                {isMobile ? null : (
                  <button
                    type="button"
                    className="od-topnav__palette-hint"
                    onClick={() => {
                      setAccountOpen(false)
                      accountButtonRef.current?.focus()
                      requestRail('hidden')
                    }}
                  >
                    <ActionMenuIcon name="menu" />
                    {railState === 'hidden' ? 'Show menu' : 'Hide menu'} <kbd>Ctrl+Shift+\</kbd>
                  </button>
                )}
                {ACCOUNT_LINKS.map((link) => {
                  if (link.modal) {
                    return (
                      <a key={link.id} href={link.href} onClick={openAccountModal(link.modal)}>
                        <ActionMenuIcon name={ACCOUNT_ICONS[link.id]} />
                        {tServer(link.label)}
                      </a>
                    )
                  }
                  if (link.preferences) {
                    return (
                      <a key={link.id} href={link.href} onClick={handlePreferencesClick}>
                        <ActionMenuIcon name={ACCOUNT_ICONS[link.id]} />
                        {tServer(link.label)}
                      </a>
                    )
                  }
                  return (
                    <a key={link.id} href={link.href} onClick={() => setAccountOpen(false)}>
                      <ActionMenuIcon name={ACCOUNT_ICONS[link.id]} />
                      {tServer(link.label)}
                    </a>
                  )
                })}
              </div>
            ) : null}
          </div>
        </div>

        <AdminCommandPalette />
      </header>

      <AccountModal
        panel={accountModal}
        onClose={() => setAccountModal(null)}
        returnFocusRef={accountButtonRef}
        onAvatarChange={(avatar) => setIdentity((current) => ({ ...current, avatar }))}
      />
      <PreferencesModalHost />
    </>
  )
}
