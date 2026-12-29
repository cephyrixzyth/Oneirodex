import { useEffect, useId, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  useTopBarReserve,
  AccountModal,
  PreferencesModalHost,
  openPreferencesModal,
  openWalkthrough,
  railIsShown,
  requestRail,
  useShellConfig,
  useViewer,
  showToast,
  signOut,
  ActionMenuIcon,
  type ActionMenuIconName,
} from '@oneirodex/ui'

import { TOPBAR_LEAD_ID, TOPBAR_SLOT_ID, TOPBAR_TITLE_ID, TOPBAR_TRAIL_ID } from './ContextBar'
import { GuestModeDialog, LeaveGuestButton } from './GuestMode'
import { IconMenu, IconUser } from './icons'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { TileSizeControl } from './TileSizeControl'
import { getPageTitle, hasTileSizeControl } from './navConfig'

/**
 * Bar one, reduced to page scope (GT-B2).
 *
 * The rail owns identity and destinations now, so everything this bar used to
 * carry for navigation is gone: brand, the five primary links, the breadcrumb
 * strip, and the eighteen-item "More" dropdown. What remains is the set of
 * things that belong to the *current page* rather than to the app — search,
 * tile size, account — plus the control that opens the rail on mobile.
 *
 * Deliberately not a a wrapper around TopNav: keeping the old component and
 * hiding parts of it with props is how a component ends up with four layout
 * modes and no clear owner. TopNav stays in the tree only until the Jinja
 * pages that still render its markup are migrated.
 */

/* `modal` entries open an AccountModal panel instead of navigating.
   Only Logout still leaves the app, because it has to. Preferences keeps its
   own existing modal — it was already one, and it is Jinja-rendered. */
const ACCOUNT_LINKS = [
  { id: 'profile', href: '/settings_profile_view', label: 'Profile', modal: 'profile' },
  { id: 'preferences', href: '/settings_panel', label: 'Preferences', preferences: true },
  { id: 'tokens', href: '/tokens', label: 'API tokens', modal: 'tokens' },
  { id: 'password', href: '/settings_password', label: 'Change Password', modal: 'password' },
  { id: 'logout', href: '/logout', label: 'Logout' },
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

export function TopBar({
  tileSize,
  onTileSizeChange,
  onOpenCommandPalette,
  onToggleRail,
  railState = 'expanded',
  isMobile = false,
  views = null,
}: LooseProps) {
  const shellConfig = useShellConfig() as LooseProps
  const {
    username = '',
    avatar: savedAvatar = '',
    showTrailers,
    showHelp,
    enableVr,
    enableActivity,
  } = shellConfig
  const { pathname, search } = useLocation()
  const pageTitle = getPageTitle(pathname, {
    showTrailers,
    showHelp,
    enableVr,
    enableActivity,
    showFamily: true,
  })
  // The game page names the tab after the game once it has loaded.
  useDocumentTitle(pageTitle, !pathname.startsWith('/game_details'))
  const showTileSize = hasTileSizeControl(pathname)
  // A picture changed in this tab shows straight away, not after a reload.
  const [newAvatar, setNewAvatar] = useState('')
  const avatar = newAvatar || savedAvatar
  const [accountOpen, setAccountOpen] = useState(false)
  const { isGuest, isChild } = useViewer()
  const [guestOpen, setGuestOpen] = useState(false)
  const [accountModal, setAccountModal] = useState<any>(null)
  const accountId = useId()
  const rootRef = useRef<any>(null)
  useTopBarReserve(rootRef)
  const accountButtonRef = useRef<HTMLButtonElement | null>(null)
  const paletteHint = commandPaletteHint()

  useEffect(() => {
    const requested = new URLSearchParams(search).get('account')
    if (
      requested === 'profile' ||
      requested === 'avatar' ||
      requested === 'password' ||
      requested === 'invites'
    ) {
      setAccountModal(requested)
    }
    if (new URLSearchParams(search).get('preferences') === '1') {
      void openPreferencesModal()
    }
  }, [search])

  useEffect(() => {
    if (!accountOpen) return undefined
    function onPointerDown(event: any) {
      if (!rootRef.current?.contains(event.target)) setAccountOpen(false)
    }
    function onKey(event: any) {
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

  async function handlePreferencesClick(event: any) {
    event.preventDefault()
    // The menu link disappears when the dialog opens. Restore to its persistent trigger.
    accountButtonRef.current?.focus()
    setAccountOpen(false)
    await openPreferencesModal()
  }

  /* Profile opens the modal directly.
     It used to open a right-hand drawer whose entire content was a list of
     links to the same five panels the modal already switches between — a menu
     in front of a menu, with the drawer adding nothing but a second click and a
     second visual language. The drawer is gone; every entry here lands on its
     panel. */
  function openAccountModal(panel: any) {
    return (event: any) => {
      event.preventDefault()
      setAccountOpen(false)
      setAccountModal(panel)
    }
  }

  return (
    <>
      <header className="od-topbar" ref={rootRef}>
        {/* The rail has three states and this button drives all of them, so
            `=== 'open'` was the wrong test: 'open' is the mobile drawer only,
            which left aria-expanded permanently false on desktop — announcing a
            collapsed rail while it sat there expanded with its labels showing.
            Shown is 'open' or 'expanded'; the one state that is not is
            'collapsed'. partials/topbar.html has always had this right. */}
        {/* Start group. Wrapped, and paired with an equally-growing actions
            group in od-shell.css, so the centre slot lands on the *page's*
            midpoint rather than on the midpoint of whatever width the two sides
            happened to leave. Unwrapped, every side control that appeared or
            changed width nudged the view switcher off centre. */}
        <div className="od-topbar__start">
          {/* Adjacent chromeless controls, not one outlined cluster.
              Open the nav, narrow the list — the same kind of job, done to the
              same list — so they sit together at the start of the bar. They
              were reported as a shared outline around hamburger + Filters;
              `.od-cbtn-group` stays for slot plumbing, but the pair no longer
              shares an edge. Nothing goes between them: the page name used to,
              which pushed Filters to a different x position on every page. */}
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
              <IconMenu />
            </button>

            {/* Lead slot: Filters, immediately after the rail toggle. */}
            <div id={TOPBAR_LEAD_ID} className="od-topbar__lead" />
          </div>

          {/* Where a page that knows its own name puts it — a Discover row's
              "see all" page, whose title is data rather than a route. Outside
              the cluster so it reads as a label beside the controls rather
              than as a third button in the group. */}
          <div id={TOPBAR_TITLE_ID} className="od-topbar__title-slot" />

          {/* The page name. It used to render only on a collapsed rail, on
              the reasoning that an expanded rail already names the active
              entry a few pixels to the left. That left the page with NO
              heading at all: the rail entry is a nav link, and the page's own
              h1 is retired under the v2 chrome, so `h1..h6` counted ZERO on 15
              routes. It is the page heading now — always present, so heading
              navigation works whatever the rail is doing.
              When ContextBar portals its own title into the lead slot,
              od-shell.css hides this copy with `display: none`, which removes
              it from the a11y tree too, so exactly one heading is exposed. */}
          {pageTitle ? <h1 className="od-topbar__section">{pageTitle}</h1> : null}
        </div>

        {views ? <div className="od-topbar__views">{views}</div> : null}

        {/* Centre slot: the page's own views and actions. Centred and growing
            outward from the middle, so adding a view keeps the strip balanced
            instead of pushing everything right. ContextBar portals here. */}
        <div id={TOPBAR_SLOT_ID} className="od-topbar__page" />

        <div className="od-topbar__actions">
          {/* One search, one visible way in: the button opens the same palette
              Ctrl+K and typing do. It is a button, not a field, so the library
              filter stays the only place that filters a list in place. */}
          <button
            type="button"
            className="od-cbtn od-workspace-search"
            aria-label="Search everything"
            title={`Search everything (${paletteHint})`}
            onClick={() => onOpenCommandPalette?.()}
          >
            <ActionMenuIcon name="search" />
            <span className="od-workspace-search__label">Search</span>
            <kbd className="od-workspace-search__key" aria-hidden="true">
              {paletteHint}
            </kbd>
          </button>

          {/* Slider, then count, then account. The count used to read first,
              on the argument that a label after its instrument reads as a value
              readout — but the slider collapses to a single dot at rest, and a
              collapsed control leading the group left its reserved width as a
              visible hole between the centre slot and the count. With the
              slider first and right-aligned inside its own reserve (see
              TileSizeControl.css), the dot rests against the count, the reserve
              falls in the bar's existing slack where nothing can see it, and
              the slider opens leftward into that slack without moving the count
              or the account button.

              Rendered only where it changes something. `--od-tile-min` is read
              by the game grid and by the card geometry derived from it; every
              other page ignored it, so the slider sat in the bar on Help,
              Notifications, Calendar and the rest doing nothing but saving a
              preference. See hasTileSizeControl. On those pages the count
              simply leads the group, which is where it used to be anyway. */}
          {/* Titles moved to Preferences → Look & density, beside tile size.
              It was a labelled checkbox holding permanent width in the bar
              for a setting a member changes once and then leaves alone, and
              it sat next to the slider it is not — one is a continuous
              control you drag while watching the grid, the other is a
              one-shot preference. The form field it writes was always in
              shared Preferences dialog; only the launcher moved. */}
          {showTileSize ? (
            <TileSizeControl
              value={tileSize || shellConfig.tileSize || '50'}
              onChange={onTileSizeChange}
              shellConfig={shellConfig}
            />
          ) : null}

          {/* Trail slot: how much is here. Still grouped with the control that
              changes it — both answer "how much am I looking at". */}
          <div id={TOPBAR_TRAIL_ID} className="od-topbar__trail" />

          {isGuest ? (
            <LeaveGuestButton />
          ) : (
            <div className="od-topnav__dropdown">
              {/* Who you are, then your face.
                It was a generic person glyph followed by a name — the one
                identity control in the product, rendered identically for every
                member, next to an avatar they had chosen and never saw. The
                name leads and the avatar closes the button, which is the order
                the eye reads a signed-in control in: label first, portrait at
                the edge nearest the window corner.

                Still `.od-cbtn`, so it is the same button as everything else in
                the bar; the avatar is sized to the control rather than the
                other way round. */}
              <button
                ref={accountButtonRef}
                type="button"
                className="od-cbtn od-topbar__account"
                aria-expanded={accountOpen}
                aria-controls={accountOpen ? accountId : undefined}
                aria-label="Account menu"
                onClick={() => setAccountOpen((open) => !open)}
              >
                <span className="od-topbar__account-name">{username || 'Account'}</span>
                {avatar ? (
                  <img
                    className="od-topbar__account-avatar"
                    src={avatar.startsWith('/') ? avatar : `/static/${avatar}`}
                    alt=""
                    width={22}
                    height={22}
                  />
                ) : (
                  <IconUser />
                )}
              </button>
              {accountOpen ? (
                <div
                  className="od-topnav__dropdown-panel od-menu-surface"
                  id={accountId}
                  role="group"
                  aria-label="Account actions"
                >
                  {username ? <div className="od-topnav__username">{username}</div> : null}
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
                  {isChild ? null : (
                    <button
                      type="button"
                      className="od-topnav__palette-hint"
                      onClick={() => {
                        setAccountOpen(false)
                        accountButtonRef.current?.focus()
                        setGuestOpen(true)
                      }}
                    >
                      <ActionMenuIcon name="lock" />
                      Guest mode
                    </button>
                  )}
                  {ACCOUNT_LINKS.map((link) => {
                    if (link.id === 'logout') {
                      return (
                        <button
                          key={link.id}
                          type="button"
                          className="od-topnav__logout"
                          data-action="logout"
                          onClick={() => {
                            setAccountOpen(false)
                            void signOut()
                              .then(() => window.location.assign('/login'))
                              .catch(() =>
                                showToast('Could not log out. Please try again.', 'error'),
                              )
                          }}
                        >
                          <ActionMenuIcon name={ACCOUNT_ICONS[link.id]} />
                          {link.label}
                        </button>
                      )
                    }
                    if (link.modal) {
                      // Still an <a href>: middle-click and "open in new tab"
                      // land on the server-rendered page, which is the fallback.
                      return (
                        <a key={link.id} href={link.href} onClick={openAccountModal(link.modal)}>
                          <ActionMenuIcon name={ACCOUNT_ICONS[link.id]} />
                          {link.label}
                        </a>
                      )
                    }
                    if (link.preferences) {
                      return (
                        <a key={link.id} href={link.href} onClick={handlePreferencesClick}>
                          <ActionMenuIcon name={ACCOUNT_ICONS[link.id]} />
                          {link.label}
                        </a>
                      )
                    }
                    return (
                      <a key={link.id} href={link.href} onClick={() => setAccountOpen(false)}>
                        <ActionMenuIcon name={ACCOUNT_ICONS[link.id]} />
                        {link.label}
                      </a>
                    )
                  })}
                </div>
              ) : null}
            </div>
          )}
        </div>
      </header>

      <AccountModal
        panel={accountModal}
        onClose={() => setAccountModal(null)}
        returnFocusRef={accountButtonRef}
        onAvatarChange={setNewAvatar}
      />
      {guestOpen ? <GuestModeDialog isGuest={false} onClose={() => setGuestOpen(false)} /> : null}
      <PreferencesModalHost />
    </>
  )
}

export default TopBar
