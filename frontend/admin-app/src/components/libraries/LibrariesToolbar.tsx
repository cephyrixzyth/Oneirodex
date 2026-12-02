import { AdminLink } from '../AdminLink'
import { CreateLibraryForm } from '../CreateLibraryForm'
import { ImportLeafLibraries } from '../ImportLeafLibraries'
import { ProposeLeafLibraries } from '../ProposeLeafLibraries'
import type { LibraryRow } from './librariesModel'
import { isScanActive, libraryStatus } from './libraryStatus'

export type AddMode = 'one' | 'propose' | 'import' | null

/** `#propose-leaf`, `#import-leaf` and `#add-library` open that add form on load. */
export function initialAddMode(): AddMode {
  try {
    const hash = window.location.hash
    if (hash === '#propose-leaf') return 'propose'
    if (hash === '#import-leaf') return 'import'
    if (hash === '#add-library') return 'one'
  } catch {
    /* ignore */
  }
  return null
}

/** One line above the Libraries table while any scan is queued or running. */
export function RunningScansBanner({ rows }: { rows: LibraryRow[] }) {
  const activeRows = rows.filter(isScanActive)
  if (!activeRows.length) return null
  return (
    <div className="od-libraries-running">
      <span className="od-libraries-status od-libraries-status--run">
        {activeRows.length === 1
          ? `${libraryStatus(activeRows[0]).label}: ${activeRows[0].name}`
          : `${activeRows.length} scans in progress`}
      </span>
      {activeRows.length === 1 && activeRows[0].last_scan?.total ? (
        <span className="od-libraries-muted">
          {activeRows[0].last_scan.done} of {activeRows[0].last_scan.total} folders
        </span>
      ) : null}
      <AdminLink className="od-cbtn" to="/scan_management?active_tab=jobs">
        View in Activity
      </AdminLink>
    </div>
  )
}

/** The add form chosen from the "+ Add library" menu, shown above the table. */
export function AddLibraryPanel({
  mode,
  onClose,
  onCreated,
}: {
  mode: Exclude<AddMode, null>
  onClose: () => void
  onCreated: () => void
}) {
  return (
    <section
      className="od-admin-panel od-libraries-add"
      id={mode === 'propose' ? 'propose-leaf' : mode === 'import' ? 'import-leaf' : 'add-library'}
      aria-label={mode === 'one' ? 'Add one library' : 'Add many libraries'}
    >
      <div className="od-libraries-add__close">
        <button type="button" className="od-cbtn" onClick={onClose}>
          Close
        </button>
      </div>
      {mode === 'one' ? <CreateLibraryForm onCreated={onCreated} /> : null}
      {mode === 'propose' ? <ProposeLeafLibraries /> : null}
      {mode === 'import' ? <ImportLeafLibraries /> : null}
    </section>
  )
}
