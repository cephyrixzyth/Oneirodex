/** One panel of a board, opened in a small window of its own. */

const params = () =>
  new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search)

/** The panel this window was opened for, or null in a normal window. */
export function panelWindowId(): string | null {
  const search = params()
  return search.get('popout') === '1' ? search.get('panel') : null
}

export function openPanelWindow(boardId: string, panelId: string) {
  const query = new URLSearchParams({ popout: '1', panel: panelId })
  const win = window.open(
    `${window.location.pathname}?${query}`,
    `od-panel-${boardId}-${panelId}`,
    'width=520,height=640,menubar=no,toolbar=no,location=no,status=no,resizable=yes',
  )
  win?.focus()
  return win
}

/**
 * A link followed inside a panel window opens in the window it came from, so
 * the small window keeps showing its panel.
 */
export function followLinkInOpener(event: {
  target: EventTarget
  preventDefault: () => void
  stopPropagation: () => void
}) {
  const link = (event.target as Element).closest?.<HTMLAnchorElement>('a[href]')
  const opener = window.opener as Window | null
  if (!link || link.target || link.origin !== window.location.origin) return
  if (!opener || opener.closed) return
  event.preventDefault()
  event.stopPropagation()
  opener.location.assign(link.href)
  opener.focus()
}
