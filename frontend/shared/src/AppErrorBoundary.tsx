import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Button } from './Button'
import { isChunkLoadError, recoverFromStaleBuild } from './staleBuild'
import './AppErrorBoundary.css'

export interface AppErrorFallbackProps {
  error: unknown
  reload: () => void
}

interface AppErrorBoundaryProps {
  children: ReactNode
  onReload?: () => void
  /** Replaces the default card (the member app draws an Onei story slide). */
  fallback?: (props: AppErrorFallbackProps) => ReactNode
  /** Changing this clears a caught error, e.g. the route path after navigation. */
  resetKey?: unknown
  /**
   * Reload once by itself when the failure is a stale build's missing chunk.
   * Off for tests that pass `onReload`; on otherwise.
   */
  autoRecover?: boolean
}

interface AppErrorBoundaryState {
  failed: boolean
  error: unknown
  recovering: boolean
  resetKey: unknown
}

/** Contains render and lazy-chunk failures without automatic reload loops. */
export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = {
    failed: false,
    error: null,
    recovering: false,
    resetKey: this.props.resetKey,
  }

  static getDerivedStateFromError(error: unknown): Partial<AppErrorBoundaryState> {
    return { failed: true, error }
  }

  static getDerivedStateFromProps(
    props: AppErrorBoundaryProps,
    state: AppErrorBoundaryState,
  ): Partial<AppErrorBoundaryState> | null {
    if (props.resetKey !== state.resetKey) {
      return { resetKey: props.resetKey, failed: false, error: null, recovering: false }
    }
    return null
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    // Do not send component stacks or user data to a remote telemetry service.
    const autoRecover = this.props.autoRecover ?? !this.props.onReload
    if (autoRecover && isChunkLoadError(error) && recoverFromStaleBuild()) {
      this.setState({ recovering: true })
    }
  }

  private reload = () => {
    if (this.props.onReload) {
      this.props.onReload()
      return
    }
    window.location.reload()
  }

  render() {
    if (this.state.failed) {
      if (this.state.recovering) {
        return (
          <p className="od-app-error__recovering" role="status">
            Oneirodex was updated. Loading the new version…
          </p>
        )
      }
      if (this.props.fallback) {
        return this.props.fallback({ error: this.state.error, reload: this.reload })
      }
      return (
        <main className="od-app-error">
          <section className="od-app-error__card" role="alert" aria-labelledby="od-app-error-title">
            <h1 id="od-app-error-title">Oneirodex hit a problem</h1>
            <p>The page could not finish loading. Reload Oneirodex to try again.</p>
            <Button type="button" variant="primary" onClick={this.reload}>
              Reload Oneirodex
            </Button>
          </section>
        </main>
      )
    }
    return this.props.children
  }
}

export default AppErrorBoundary
