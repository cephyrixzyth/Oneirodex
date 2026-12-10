/**
 * Uninstall confirmation (HEROIC-UNINSTALL-01). Same hand-built modal style as
 * the download version picker: Escape / backdrop cancel, Tab stays inside.
 *
 * Resolves `keep` (the default: uninstall and keep known in-folder saves),
 * `delete` (uninstall and delete those saves too) or `null` (cancel, or no DOM).
 */
export type UninstallChoice = 'keep' | 'delete'

export function promptForUninstall(
  gameName: string,
  keptSaveFolders: string[],
): Promise<UninstallChoice | null> {
  if (typeof document === 'undefined' || !document.body) {
    return Promise.resolve(null)
  }
  return new Promise<UninstallChoice | null>((resolve) => {
    const returnFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    let settled = false

    const overlay = document.createElement('div')
    overlay.className = 'od-version-overlay od-uninstall-overlay'
    overlay.setAttribute('role', 'dialog')
    overlay.setAttribute('aria-modal', 'true')

    const panel = document.createElement('div')
    panel.className = 'od-version-panel'
    const heading = document.createElement('h3')
    heading.id = 'od-uninstall-title'
    // textContent throughout: server-supplied names are never parsed as markup.
    heading.textContent = `Uninstall ${gameName}?`
    overlay.setAttribute('aria-labelledby', heading.id)

    const lede = document.createElement('p')
    lede.className = 'muted'
    lede.id = 'od-uninstall-desc'
    overlay.setAttribute('aria-describedby', lede.id)
    panel.append(heading, lede)

    if (keptSaveFolders.length > 0) {
      lede.textContent =
        'This game keeps saves inside its game folder. Uninstall keeps them and puts them back if you install it again:'
      const list = document.createElement('ul')
      list.className = 'od-uninstall-saves'
      for (const folder of keptSaveFolders) {
        const item = document.createElement('li')
        const code = document.createElement('code')
        code.textContent = folder
        item.append(code)
        list.append(item)
      }
      panel.append(list)
    } else {
      lede.textContent =
        'The game files are removed from this PC. Saves in your Documents and AppData folders are not touched. No save folder inside the game folder is known for this game.'
    }

    const actions = document.createElement('div')
    actions.className = 'od-version-actions'
    const cancelButton = document.createElement('button')
    cancelButton.type = 'button'
    cancelButton.className = 'od-version-cancel secondary'
    cancelButton.textContent = 'Cancel'
    cancelButton.addEventListener('click', () => finish(null))
    actions.append(cancelButton)
    if (keptSaveFolders.length > 0) {
      const deleteButton = document.createElement('button')
      deleteButton.type = 'button'
      deleteButton.className = 'secondary od-uninstall-delete'
      deleteButton.textContent = 'Uninstall and delete saves'
      deleteButton.addEventListener('click', () => finish('delete'))
      actions.append(deleteButton)
    }
    const confirmButton = document.createElement('button')
    confirmButton.type = 'button'
    confirmButton.className = 'od-version-confirm primary'
    confirmButton.textContent = keptSaveFolders.length > 0 ? 'Uninstall, keep saves' : 'Uninstall'
    confirmButton.addEventListener('click', () => finish('keep'))
    actions.append(confirmButton)

    panel.append(actions)
    overlay.append(panel)
    overlay.addEventListener('mousedown', (event) => {
      if (event.target === overlay) finish(null)
    })

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        finish(null)
      } else if (event.key === 'Tab') {
        const focusable = Array.from(overlay.querySelectorAll<HTMLElement>('button:not(:disabled)'))
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (!first || !last) {
          event.preventDefault()
          return
        }
        const active = document.activeElement
        if (event.shiftKey && (active === first || !overlay.contains(active))) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && (active === last || !overlay.contains(active))) {
          event.preventDefault()
          first.focus()
        }
      }
    }

    function finish(result: UninstallChoice | null): void {
      if (settled) return
      settled = true
      document.removeEventListener('keydown', onKeyDown, true)
      overlay.remove()
      if (returnFocus?.isConnected) returnFocus.focus()
      resolve(result)
    }

    document.addEventListener('keydown', onKeyDown, true)
    document.body.append(overlay)
    confirmButton.focus()
  })
}
