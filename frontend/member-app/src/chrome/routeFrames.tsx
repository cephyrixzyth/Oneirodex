import { Suspense, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { AppErrorBoundary } from '@oneirodex/ui'
import { LoadingOverlay } from '../components/LoadingOverlay'
import { OneiErrorSlide, errorKindOf } from '../components/OneiErrorSlide'

/**
 * Route fallback that holds the layout (GT-B9).
 *
 * This used to be a single line of text. Navigating to any lazy route therefore
 * collapsed the whole content pane to one line and expanded it again a frame
 * later — the "page vanishes for a split second" flash, and the reason text
 * appears to jump on every navigation. The height reservation is the fix; the
 * overlay is just so the wait is legible.
 */
function RouteFallback() {
  return (
    <div className="od-route-fallback" role="status" aria-live="polite">
      <LoadingOverlay active blocking delayMs={120} label="Loading…" />
    </div>
  )
}

export function LazyPage({ children }: { children: ReactNode }) {
  return <Suspense fallback={<RouteFallback />}>{children}</Suspense>
}

/**
 * Catches a failing page inside the shell, so the rail and top bar stay and
 * the member can go somewhere else. Cleared by navigating. A page whose
 * download failed because the browser held an older build reloads once on its
 * own (see staleBuild.ts) before this is ever shown.
 */
export function RoutePane({ children }: { children: ReactNode }) {
  const location = useLocation()
  return (
    <AppErrorBoundary
      resetKey={location.pathname}
      fallback={({ error, reload }) => (
        <OneiErrorSlide kind={errorKindOf(error)} onReload={reload} />
      )}
    >
      {children}
    </AppErrorBoundary>
  )
}
