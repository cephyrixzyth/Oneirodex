import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { lazy, Suspense } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { AppErrorBoundary } from './AppErrorBoundary'

function BrokenView(): never {
  throw new Error('private component detail')
}

describe('AppErrorBoundary', () => {
  it('shows a safe recovery action after a render failure', () => {
    const onReload = vi.fn()
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      render(
        <AppErrorBoundary onReload={onReload}>
          <BrokenView />
        </AppErrorBoundary>,
      )
      expect(screen.getByRole('alert')).toHaveTextContent('Oneirodex hit a problem')
      expect(screen.queryByText('private component detail')).not.toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: 'Reload Oneirodex' }))
      expect(onReload).toHaveBeenCalledOnce()
    } finally {
      consoleError.mockRestore()
    }
  })

  it('contains a rejected lazy import and keeps the recovery action accessible', async () => {
    const onReload = vi.fn()
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const BrokenLazyView = lazy(async () => {
      throw new Error('private lazy chunk detail')
    })
    try {
      render(
        <AppErrorBoundary onReload={onReload}>
          <Suspense fallback={<p>Loading route</p>}>
            <BrokenLazyView />
          </Suspense>
        </AppErrorBoundary>,
      )

      const alert = await screen.findByRole('alert')
      expect(alert).toHaveTextContent('Oneirodex hit a problem')
      expect(screen.queryByText('private lazy chunk detail')).not.toBeInTheDocument()
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Reload Oneirodex' })).toBeVisible(),
      )
      fireEvent.click(screen.getByRole('button', { name: 'Reload Oneirodex' }))
      expect(onReload).toHaveBeenCalledOnce()
    } finally {
      consoleError.mockRestore()
    }
  })

  it('draws a custom fallback with the error, and clears it when the reset key changes', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const fallback = ({ error }: { error: unknown }) => (
        <p role="alert">fallback for {(error as Error).name}</p>
      )
      const { rerender } = render(
        <AppErrorBoundary fallback={fallback} resetKey="/wishlist">
          <BrokenView />
        </AppErrorBoundary>,
      )
      expect(screen.getByRole('alert')).toHaveTextContent('fallback for Error')
      rerender(
        <AppErrorBoundary fallback={fallback} resetKey="/library">
          <p>library page</p>
        </AppErrorBoundary>,
      )
      expect(screen.getByText('library page')).toBeInTheDocument()
    } finally {
      consoleError.mockRestore()
    }
  })

  it('reloads by itself once when a lazy page fails because the build changed', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    window.sessionStorage.clear()
    const StaleChunk = lazy(async () => {
      throw new TypeError(
        'Failed to fetch dynamically imported module: /static/dist/x/chunks/Page-abc12345.js',
      )
    })
    try {
      render(
        <AppErrorBoundary>
          <Suspense fallback={<p>Loading route</p>}>
            <StaleChunk />
          </Suspense>
        </AppErrorBoundary>,
      )
      // jsdom cannot navigate, so the reload itself is covered in staleBuild.test.ts.
      expect(await screen.findByRole('status')).toHaveTextContent('Oneirodex was updated')
      expect(window.sessionStorage.getItem('od.staleBuildReloadAt')).not.toBeNull()
    } finally {
      consoleError.mockRestore()
      window.sessionStorage.clear()
    }
  })
})
