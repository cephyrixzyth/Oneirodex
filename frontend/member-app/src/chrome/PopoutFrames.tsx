import { Outlet } from 'react-router-dom'
import { RoutePane } from './routeFrames'

/* Pop-out windows render the route alone (GT-B17): no rail, no top bar, no
   dock. They are small by definition, and the chrome is navigation for a
   session that already has a main window. */

/** A window holding one panel of a board. */
export function PanelWindowFrame() {
  return (
    <main id="main-content" className="od-popout-main" tabIndex={-1}>
      <RoutePane>
        <Outlet />
      </RoutePane>
    </main>
  )
}

/* A chat client, not the site with its chrome removed.
   The pop-out was a bare <main>, which at 420px read as a panel but on a
   maximised window simply became the normal page with no navigation —
   "just another instance of the site". `od-popout` gives it its own
   identity at any width: a titled surface that stays a chat client
   rather than a page that lost its bars. */
export function ChatPopoutFrame() {
  return (
    <div className="od-popout" data-surface="chat">
      <header className="od-popout__bar">
        <span className="od-popout__mark od-brand-mark" aria-hidden="true" />
        <span className="od-popout__title">Chat</span>
      </header>
      <main id="main-content" className="od-popout-main" tabIndex={-1}>
        <RoutePane>
          <Outlet />
        </RoutePane>
      </main>
    </div>
  )
}
