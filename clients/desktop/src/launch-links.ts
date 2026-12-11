/**
 * `oneirodex://launch/<game>` links (HEROIC-LINK-01).
 *
 * The native side validates the link and hands only the game's UUID here. A
 * link only asks: the game must already be installed on this PC, and the user
 * confirms in this window before anything starts, so a link on a web page can
 * never launch a game by itself.
 */
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'

import { isTauriRuntime } from './config-store.js'

const GAME_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** The link for a game, as the web app and shortcuts write it. */
export function launchLinkFor(gameUuid: string): string {
  return `oneirodex://launch/${gameUuid.toLowerCase()}`
}

/**
 * Deliver each launch link to `onLink`: the one that opened the app (cold
 * start) and every one that arrives while it runs.
 */
export async function startLaunchLinks(onLink: (gameUuid: string) => void): Promise<() => void> {
  if (!isTauriRuntime()) return () => undefined
  const drain = async () => {
    const pending = await invoke<string | null>('take_pending_deep_link').catch(() => null)
    if (typeof pending === 'string' && GAME_UUID.test(pending)) onLink(pending)
  }
  const unlisten = await listen<string>('launch-link', () => void drain())
  await drain()
  return unlisten
}

/** Ask before launching from a link. Resolves true only on an explicit Launch. */
export function confirmLinkLaunch(gameName: string): Promise<boolean> {
  if (typeof document === 'undefined' || !document.body) return Promise.resolve(false)
  return new Promise<boolean>((resolve) => {
    const returnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    let settled = false

    const overlay = document.createElement('div')
    overlay.className = 'od-version-overlay od-launch-link-overlay'
    overlay.setAttribute('role', 'dialog')
    overlay.setAttribute('aria-modal', 'true')
    const panel = document.createElement('div')
    panel.className = 'od-version-panel'
    const heading = document.createElement('h3')
    heading.id = 'od-launch-link-title'
    heading.textContent = `Launch ${gameName}?`
    overlay.setAttribute('aria-labelledby', heading.id)
    const lede = document.createElement('p')
    lede.className = 'muted'
    lede.id = 'od-launch-link-desc'
    lede.textContent = 'A launch link asked to start this game on this PC.'
    overlay.setAttribute('aria-describedby', lede.id)

    const actions = document.createElement('div')
    actions.className = 'od-version-actions'
    const cancelButton = document.createElement('button')
    cancelButton.type = 'button'
    cancelButton.className = 'od-version-cancel secondary'
    cancelButton.textContent = 'Cancel'
    cancelButton.addEventListener('click', () => finish(false))
    const launchButton = document.createElement('button')
    launchButton.type = 'button'
    launchButton.className = 'od-version-confirm primary'
    launchButton.textContent = 'Launch'
    launchButton.addEventListener('click', () => finish(true))
    actions.append(cancelButton, launchButton)
    panel.append(heading, lede, actions)
    overlay.append(panel)
    overlay.addEventListener('mousedown', (event) => {
      if (event.target === overlay) finish(false)
    })

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        finish(false)
      } else if (event.key === 'Tab') {
        event.preventDefault()
        ;(document.activeElement === launchButton ? cancelButton : launchButton).focus()
      }
    }

    function finish(result: boolean): void {
      if (settled) return
      settled = true
      document.removeEventListener('keydown', onKeyDown, true)
      overlay.remove()
      if (returnFocus?.isConnected) returnFocus.focus()
      resolve(result)
    }

    document.addEventListener('keydown', onKeyDown, true)
    document.body.append(overlay)
    // Focus starts on Cancel: a stray Enter must not launch anything.
    cancelButton.focus()
  })
}
