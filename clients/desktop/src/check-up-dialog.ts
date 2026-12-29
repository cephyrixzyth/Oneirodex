/** The two windows of the check-up: what is wrong with a game, and what to clear. */
import {
  describeCleared,
  formatBytes,
  LEFTOVER_GROUPS,
  leftoverName,
  type Cleared,
  type Leftover,
} from './check-up.js'

interface DialogParts {
  body: HTMLElement
  actions: HTMLElement
  close: () => void
}

let dialogCount = 0

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = '',
  className = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  // textContent throughout: game names are never parsed as markup.
  if (text) node.textContent = text
  if (className) node.className = className
  return node
}

function button(label: string, className: string, onClick: () => void): HTMLButtonElement {
  const node = element('button', label, className)
  node.type = 'button'
  node.addEventListener('click', onClick)
  return node
}

function openDialog(title: string): DialogParts {
  const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  const overlay = element('div', '', 'od-version-overlay')
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  const panel = element('div', '', 'od-version-panel od-check-panel')
  const heading = element('h3', title)
  heading.id = `od-check-title-${++dialogCount}`
  overlay.setAttribute('aria-labelledby', heading.id)
  const body = element('div', '', 'od-check-body')
  const actions = element('div', '', 'od-version-actions')
  panel.append(heading, body, actions)
  overlay.append(panel)

  function close(): void {
    document.removeEventListener('keydown', onKeyDown, true)
    overlay.remove()
    if (returnFocus?.isConnected) returnFocus.focus()
  }
  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (event.key === 'Tab') {
      const stops = Array.from(
        overlay.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)'),
      )
      const edge = event.shiftKey ? stops[0] : stops[stops.length - 1]
      if (!edge || document.activeElement === edge || !overlay.contains(document.activeElement)) {
        event.preventDefault()
        ;(event.shiftKey ? stops[stops.length - 1] : stops[0])?.focus()
      }
    }
  }
  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) close()
  })
  document.addEventListener('keydown', onKeyDown, true)
  document.body.append(overlay)
  return { body, actions, close }
}

/** Shows the reasons, or says that nothing was found and what to try. */
export function showCheckResult(
  gameName: string,
  lines: string[],
  onInstallRuntimes?: () => void,
): void {
  const { body, actions, close } = openDialog(
    lines.length ? `Why ${gameName} may not start` : `Nothing is wrong with ${gameName}`,
  )
  if (lines.length) {
    const list = element('ul', '', 'od-check-list')
    for (const line of lines) list.append(element('li', line))
    body.append(list)
  } else {
    body.append(
      element(
        'p',
        'The files are there, they fit this computer, and nothing it asks for at the start is missing. If it still closes at once, update your graphics driver, or start it from its own folder to see its message.',
      ),
    )
  }
  if (onInstallRuntimes)
    actions.append(
      button('Install runtimes', 'primary', () => {
        close()
        onInstallRuntimes()
      }),
    )
  const done = button('Close', 'od-version-cancel secondary', close)
  actions.append(done)
  done.focus()
}

export interface CleanUpWork {
  games: readonly { uuid?: unknown; name?: unknown }[]
  list: () => Promise<Leftover[]>
  clear: (paths: string[]) => Promise<Cleared>
}

/** Lists files no game needs, by kind, and removes the ticked ones. */
export async function showCleanUp({ games, list, clear }: CleanUpWork): Promise<void> {
  const { body, actions, close } = openDialog('Clear leftover files')
  const status = element('p', 'Looking through the downloads and games of this app…')
  status.setAttribute('role', 'status')
  const groups = element('div', '', 'od-check-groups')
  body.append(groups, status)
  const ticked = new Map<string, number>()
  const remove = button('Remove', 'primary', () => void run())
  const done = button('Close', 'od-version-cancel secondary', close)
  actions.append(done, remove)
  done.focus()

  function count(): void {
    const bytes = [...ticked.values()].reduce((sum, size) => sum + size, 0)
    remove.disabled = ticked.size === 0
    remove.textContent = ticked.size
      ? `Remove ${ticked.size} ${ticked.size === 1 ? 'item' : 'items'} (${formatBytes(bytes)})`
      : 'Remove'
  }

  function draw(items: Leftover[]): void {
    groups.replaceChildren()
    ticked.clear()
    for (const [kind, group] of Object.entries(LEFTOVER_GROUPS)) {
      const rows = items.filter((item) => item.kind === kind)
      if (!rows.length) continue
      const set = element('fieldset', '', 'od-check-group')
      set.append(element('legend', group.title), element('p', group.hint, 'muted'))
      for (const item of rows) {
        const label = element('label', '', 'checkbox-row')
        const box = element('input')
        box.type = 'checkbox'
        box.checked = group.ticked
        if (group.ticked) ticked.set(item.path, item.bytes)
        box.addEventListener('change', () => {
          if (box.checked) ticked.set(item.path, item.bytes)
          else ticked.delete(item.path)
          count()
        })
        label.title = item.path
        label.append(box, ` ${leftoverName(item, games)} · ${formatBytes(item.bytes)}`)
        set.append(label)
      }
      groups.append(set)
    }
    count()
  }

  async function load(after = ''): Promise<void> {
    try {
      const items = await list()
      draw(items)
      status.textContent = after || (items.length ? '' : 'Nothing to clear.')
    } catch (error) {
      draw([])
      status.textContent = `The files could not be listed: ${error instanceof Error ? error.message : String(error)}`
    }
  }

  async function run(): Promise<void> {
    remove.disabled = true
    status.textContent = 'Removing…'
    try {
      await load(describeCleared(await clear([...ticked.keys()])))
    } catch (error) {
      count()
      status.textContent = `Nothing was removed: ${error instanceof Error ? error.message : String(error)}`
    }
    done.focus()
  }

  count()
  await load()
}
