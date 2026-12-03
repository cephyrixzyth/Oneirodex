import { useEffect } from 'react'

import { Page } from '../components/Page'

/** The full guide. It lives in the member app, so leaving is a document load. */
export const HELP_PAGE_HREF = '/help'

/** Swappable in tests (jsdom cannot navigate). */
export const helpNavigation = {
  open(href: string) {
    window.location.replace(href)
  },
}

/**
 * `/admin/help` used to be a list of quick links to admin sections, so the
 * rail's Help row never reached a help page. The URL stays routable for old
 * bookmarks and sends the browser straight on to the real Help page.
 */
export function AdminHelpPage() {
  useEffect(() => {
    helpNavigation.open(HELP_PAGE_HREF)
  }, [])

  return (
    <Page title="Admin help" lede="Opening the Help page…">
      <p className="od-admin-lede">
        If nothing happens, <a href={HELP_PAGE_HREF}>open Help</a>.
      </p>
    </Page>
  )
}
