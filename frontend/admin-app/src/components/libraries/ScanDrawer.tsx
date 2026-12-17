import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Button, PageStatus } from '@oneirodex/ui'
import { ScanConflictModal } from '../ScanConflictModal'
import { ServerFolderBrowser } from '../ServerFolderBrowser'
import { ScanForm } from '../../pages/ScanForm'
import { useScanControls } from '../../pages/useScanControls'
import { AdminLink } from '../AdminLink'
import type { LibraryRow } from './librariesModel'
import { scanStatusLabel } from './libraryStatus'
import '../../pages/ScanControlsPage.css'
import './ScanDrawer.css'

/**
 * Scan options for one library, in a side drawer over the Library table.
 * Replaces the old standalone "Scanning" page: the row you clicked is the
 * library, so the form only asks where, how and how often. Opened without a
 * row ("Scan…" in the toolbar), it shows the library picker too.
 */
export function ScanDrawer({
  library,
  onClose,
  onStarted,
}: {
  library: LibraryRow | null
  onClose: () => void
  onStarted?: () => void
}) {
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement | null>(null)
  const controls = useScanControls({
    libraryUuid: library?.uuid || '',
    onStarted: () => {
      onStarted?.()
      onClose()
    },
  })
  const { loading, loadError, setRevision, browseOpen, setBrowseOpen, rootId, folder } = controls

  useEffect(() => {
    panelRef.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !controls.scanning && !browseOpen && !controls.conflictOpen)
        onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [browseOpen, controls.conflictOpen, controls.scanning, onClose])

  const status = library ? scanStatusLabel(library) : ''
  // Portalled to <body>: the admin main pane is its own stacking context, so a
  // drawer rendered inside it would sit under the top bar.
  return createPortal(
    <div
      className="od-scan-drawer"
      onClick={(event) => {
        // Only a click on the dimmed backdrop itself closes the drawer. The
        // folder picker and conflict dialog are portalled modals, but React
        // still bubbles their clicks through this element: without this check,
        // choosing a folder closed the whole drawer and nothing could be scanned.
        if (event.target !== event.currentTarget || controls.scanning) return
        onClose()
      }}
    >
      <div
        ref={panelRef}
        className="od-scan-drawer__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="od-scan-drawer__head">
          <div>
            <h2 id={titleId} className="od-scan-drawer__title">
              {library ? `Scan ${library.name}` : 'Start or schedule a scan'}
            </h2>
            {library ? (
              <p className="od-scan-drawer__meta">
                {library.last_scan_folder ? `${library.last_scan_folder} · ` : ''}
                {status}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            className="od-scan-drawer__close"
            aria-label="Close scan options"
            onClick={onClose}
            disabled={controls.scanning}
          >
            ×
          </button>
        </div>
        <PageStatus
          loading={loading}
          loadingMessage="Loading scan locations…"
          error={loadError || null}
        />
        {loadError ? (
          <Button onClick={() => setRevision((value) => value + 1)}>Retry</Button>
        ) : null}
        <ScanForm
          controls={controls}
          hideLibrary={Boolean(library)}
          id="automatic-scan"
          className="od-scan-controls od-scan-drawer__form"
        />
        {library ? (
          <AdminLink
            className="od-scan-drawer__manual"
            to={`/scan_management?active_tab=manual&library_uuid=${encodeURIComponent(library.uuid)}`}
          >
            Identify games in this library by hand
          </AdminLink>
        ) : null}
      </div>
      <ServerFolderBrowser
        open={browseOpen}
        onClose={() => setBrowseOpen(false)}
        title="Choose a scan folder"
        initialRootId={rootId}
        initialPath={folder}
        onSelect={({ root, relativePath }) => {
          controls.invalidateManualPreview()
          controls.setRootId(root.id)
          controls.setFolder(relativePath)
        }}
      />
      <ScanConflictModal
        open={controls.conflictOpen}
        busy={controls.scanning}
        onChoose={controls.onConflictChoose}
        onClose={controls.onConflictClose}
      />
    </div>,
    document.body,
  )
}
