import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { getJson, postJsonResult } from '../api/adminApi'
import { DataTable, type DataTableColumn } from './DataTable'
import { gameCountHeat } from './gameCountHeat'
import { ScanConflictModal } from './ScanConflictModal'
import { useLibraryScan } from '../hooks/useLibraryScan'
import { showToast } from '../utils/toast'
import { Button, PageStatus } from '@oneirodex/ui'
import {
  BATCH_EDIT_URL,
  BATCH_SCAN_URL,
  CATALOG_REFRESH_FLAG,
  DEFAULT_LIBRARY_IMAGE,
  groupLabel,
  libraryThumb,
} from './libraries/librariesModel'
import type { LibraryRow, PlatformSummary } from './libraries/librariesModel'
import { LibrariesTrailSummary, kickCatalogRefresh } from './libraries/LibrariesTrailSummary'
import { GroupDialog } from './libraries/GroupDialog'
import { CreateLibraryForm } from './CreateLibraryForm'
import { BatchLibraryEditModal, type LibraryEditTarget } from './BatchLibraryEditModal'
import { DeleteLibrariesModal } from './DeleteLibrariesModal'
import { ProposeLeafLibraries } from './ProposeLeafLibraries'
import { ImportLeafLibraries } from './ImportLeafLibraries'
import { ScanDrawer } from './libraries/ScanDrawer'
import { MenuButton } from './libraries/MenuButton'
import { isScanActive, libraryStatus, timeAgo } from './libraries/libraryStatus'
import { AdminLink } from './AdminLink'
import './LibrariesPanel.css'

type AddMode = 'one' | 'propose' | 'import' | null

function initialAddMode(): AddMode {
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

/** `?scan=<library uuid>` (or `?scan=pick`) opens the scan drawer on load. */
function initialScanParam(): string {
  try {
    return new URLSearchParams(window.location.search).get('scan') || ''
  } catch {
    return ''
  }
}

export function LibrariesPanel({
  panelEl: _panelEl = null,
  managementActions,
  children,
}: {
  panelEl?: Element | null
  /** Buttons beside Add library in the toolbar (Library tools, Scan all). */
  managementActions?: ReactNode
  /** Shown between the toolbar and the table (an open library tool). */
  children?: ReactNode
}) {
  const [rows, setRows] = useState<LibraryRow[] | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [platformFilter, setPlatformFilter] = useState('')
  const [groupTargets, setGroupTargets] = useState<LibraryRow[] | null>(null)
  const [groupBusy, setGroupBusy] = useState(false)
  const [editTargets, setEditTargets] = useState<LibraryEditTarget[] | null>(null)
  const [deleteTargets, setDeleteTargets] = useState<LibraryEditTarget[] | null>(null)
  const [addMode, setAddMode] = useState<AddMode>(initialAddMode)
  const [scanParam, setScanParam] = useState(initialScanParam)
  const [drawer, setDrawer] = useState<{ library: LibraryRow | null } | null>(null)
  const { conflictOpen, busyKey, startScan, onConflictChoose, onConflictClose } = useLibraryScan()

  const reload = useCallback(() => {
    setError(null)
    return getJson('/api/get_libraries')
      .then((data) => setRows(Array.isArray(data) ? data : []))
      .catch((err) => {
        setError(err)
        setRows(null)
      })
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => {
    if (!rows?.length) return undefined
    void kickCatalogRefresh(rows).then((refreshed) => {
      if (!refreshed) return
      /* After a first-wave IGDB refresh, reload once so DAT/IGDB totals replace estimates. */
      const flagged = (() => {
        try {
          return window.sessionStorage?.getItem(`${CATALOG_REFRESH_FLAG}:reloaded`)
        } catch {
          return '1'
        }
      })()
      if (flagged) return
      try {
        window.sessionStorage?.setItem(`${CATALOG_REFRESH_FLAG}:reloaded`, '1')
      } catch {
        /* ignore */
      }
      void reload()
    })
    return undefined
  }, [rows, reload])

  useEffect(() => {
    if (!scanParam || !rows) return
    const library = rows.find((lib) => lib.uuid === scanParam) || null
    setDrawer({ library })
    setScanParam('')
  }, [rows, scanParam])

  const toggleOne = useCallback((uuid: string, on: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (on) next.add(uuid)
      else next.delete(uuid)
      return next
    })
  }, [])

  const toggleAll = useCallback(
    (on: boolean) => {
      if (!rows) return
      setSelected(on ? new Set(rows.map((r) => r.uuid)) : new Set())
    },
    [rows],
  )

  const selectedList = useMemo(() => {
    if (!rows) return []
    return rows.filter((r) => selected.has(r.uuid))
  }, [rows, selected])

  const askDelete = useCallback((targets: { uuid: string; name: string }[]) => {
    if (targets.length) setDeleteTargets(targets)
  }, [])

  const onLibrariesDeleted = useCallback(() => {
    setDeleteTargets(null)
    setSelected(new Set())
    void reload()
  }, [reload])

  const openEdit = useCallback((targets: Array<{ uuid: string; name: string }>) => {
    if (!targets.length) return
    setEditTargets(targets)
  }, [])

  const openBatchEdit = useCallback(() => {
    openEdit(selectedList)
  }, [openEdit, selectedList])

  const batchScan = useCallback(async () => {
    if (!selectedList.length) return
    const { ok, data } = await postJsonResult(BATCH_SCAN_URL, {
      library_uuids: selectedList.map((r) => r.uuid),
      queue_policy: 'queue',
    })
    if (!ok) {
      showToast(data?.error || data?.message || 'Batch scan failed.', 'error')
      return
    }
    showToast(data?.message || `Queued scan for ${selectedList.length} libraries.`, 'success')
  }, [selectedList])

  const saveGroup = useCallback(
    async (name: string) => {
      if (!groupTargets?.length) return
      setGroupBusy(true)
      const { ok, data } = await postJsonResult(BATCH_EDIT_URL, {
        library_uuids: groupTargets.map((r) => r.uuid),
        group_name: name,
      })
      setGroupBusy(false)
      if (!ok) {
        showToast(data?.error || data?.message || 'Could not update group.', 'error')
        return
      }
      setGroupTargets(null)
      void reload()
    },
    [groupTargets, reload],
  )

  useEffect(() => {
    const onDeleted = () => {
      setSelected(new Set())
      void reload()
    }
    window.addEventListener('od-libraries-deleted', onDeleted)
    return () => window.removeEventListener('od-libraries-deleted', onDeleted)
  }, [reload])

  const anyGrouped = Boolean(rows?.some((lib) => groupLabel(lib)))
  const existingGroups = useMemo(() => {
    const seen = new Set<string>()
    const names: string[] = []
    for (const lib of rows || []) {
      const name = groupLabel(lib)
      if (!name || seen.has(name.toLowerCase())) continue
      seen.add(name.toLowerCase())
      names.push(name)
    }
    return names
  }, [rows])

  const visibleRows = useMemo(() => {
    if (!rows) return []
    const wanted = platformFilter.trim().toLowerCase()
    if (!wanted) return rows
    return rows.filter(
      (lib) =>
        String(lib.platform || '')
          .trim()
          .toLowerCase() === wanted,
    )
  }, [platformFilter, rows])

  const totalGames = useMemo(
    () => (rows || []).reduce((sum, lib) => sum + (Number(lib.game_count) || 0), 0),
    [rows],
  )

  const totalUnmatched = useMemo(
    () => (rows || []).reduce((sum, lib) => sum + (Number(lib.unmatched_count) || 0), 0),
    [rows],
  )

  const platforms = useMemo(() => {
    const byPlatform = new Map<string, PlatformSummary>()
    for (const lib of rows || []) {
      const platform = String(lib.platform || '').trim() || 'Unknown'
      const current = byPlatform.get(platform) || { platform, games: 0, unmatched: 0 }
      current.games += Number(lib.game_count) || 0
      current.unmatched += Number(lib.unmatched_count) || 0
      byPlatform.set(platform, current)
    }
    return [...byPlatform.values()].sort((a, b) =>
      a.platform.localeCompare(b.platform, undefined, { numeric: true }),
    )
  }, [rows])

  const actionButtons = useCallback(
    (lib: LibraryRow) => (
      <div
        className="od-cbtn-group od-libraries-actions"
        role="group"
        aria-label={`${lib.name} actions`}
      >
        <button
          type="button"
          className="od-cbtn od-libraries-actions__scan"
          aria-label={`Scan ${lib.name}`}
          disabled={busyKey === lib.uuid}
          onClick={() => setDrawer({ library: lib })}
        >
          {busyKey === lib.uuid ? '…' : 'Scan'}
        </button>
        <MenuButton
          label={`More actions for ${lib.name}`}
          className="od-cbtn od-libraries-actions__more"
          items={[
            {
              label: 'Rescan with last settings',
              disabled: !lib.last_scan_folder,
              onSelect: () =>
                void startScan({ key: lib.uuid, libraryUuid: lib.uuid, label: lib.name }),
            },
            { label: 'Edit', onSelect: () => openEdit([{ uuid: lib.uuid, name: lib.name }]) },
            { label: 'Group', onSelect: () => setGroupTargets([lib]) },
            {
              label: 'Delete',
              danger: true,
              onSelect: () => askDelete([{ uuid: lib.uuid, name: lib.name }]),
            },
          ]}
        >
          ⋯
        </MenuButton>
      </div>
    ),
    [askDelete, busyKey, openEdit, startScan],
  )

  const columns = useMemo(() => {
    const cols: DataTableColumn[] = [
      {
        key: 'select',
        label: (
          <span className="od-libraries-select-all">
            <input
              type="checkbox"
              className="form-check-input"
              checked={Boolean(rows?.length && selected.size === rows.length)}
              ref={(el) => {
                if (el && rows) {
                  el.indeterminate = selected.size > 0 && selected.size < rows.length
                }
              }}
              onChange={(event) => toggleAll(event.target.checked)}
              aria-label="Select all libraries"
              title="Select all"
            />
          </span>
        ),
        sortable: false,
        filterable: false,
        render: (lib) => (
          <input
            type="checkbox"
            className="form-check-input od-library-row-check"
            checked={selected.has(lib.uuid)}
            data-library-uuid={lib.uuid}
            data-library-name={lib.name}
            aria-label={`Select ${lib.name}`}
            onChange={(event) => toggleOne(lib.uuid, event.target.checked)}
          />
        ),
      },
    ]
    if (anyGrouped) {
      cols.push({
        key: 'group_name',
        label: 'Group',
        value: (lib) => groupLabel(lib),
      })
    }
    cols.push(
      {
        key: 'name',
        label: 'Library',
        value: (lib) => lib.name || '',
        render: (lib) => (
          <span className="od-libraries-name">
            <img
              className="od-libraries-name__thumb"
              src={libraryThumb(lib.image_url)}
              alt=""
              width={30}
              height={30}
              loading="lazy"
              onError={(event) => {
                if (event.currentTarget.src.endsWith(DEFAULT_LIBRARY_IMAGE)) return
                event.currentTarget.src = DEFAULT_LIBRARY_IMAGE
              }}
            />
            <span className="od-libraries-name__text">{lib.name}</span>
          </span>
        ),
      },
      {
        key: 'platform',
        label: 'Platform',
        value: (lib) => lib.platform || '',
      },
      {
        key: 'game_count',
        label: 'Games',
        value: (lib) => Number(lib.game_count) || 0,
        render: (lib) => {
          const heat = gameCountHeat(lib.game_count, lib.platform_total)
          return (
            <span
              className="od-libraries-count"
              style={heat ? { color: heat.color } : undefined}
              title={heat?.title}
            >
              {Number(lib.game_count) || 0}
            </span>
          )
        },
      },
      {
        key: 'unmatched_count',
        label: 'Review',
        value: (lib) => Number(lib.unmatched_count) || 0,
        render: (lib) => {
          const n = Number(lib.unmatched_count) || 0
          if (!n) return <span className="od-libraries-muted">—</span>
          return (
            <AdminLink
              className="od-libraries-review"
              to={`/scan_management?active_tab=unmatched&library_uuid=${encodeURIComponent(lib.uuid)}`}
              title={`${n} folders in ${lib.name} need review`}
            >
              {n}
            </AdminLink>
          )
        },
      },
      {
        key: 'last_scan',
        label: 'Last scan',
        value: (lib) => (lib.last_scan?.at ? Date.parse(lib.last_scan.at) || 0 : 0),
        render: (lib) => {
          const at = timeAgo(lib.last_scan?.at)
          return (
            <span className="od-libraries-muted" title={lib.last_scan?.at || undefined}>
              {at || 'Never'}
            </span>
          )
        },
      },
      {
        key: 'status',
        label: 'Status',
        value: (lib) => libraryStatus(lib).label,
        render: (lib) => {
          const { tone, label } = libraryStatus(lib)
          return (
            <span
              className={`od-libraries-status od-libraries-status--${tone}`}
              title={lib.last_scan?.error || undefined}
            >
              {label}
            </span>
          )
        },
      },
      {
        key: 'actions',
        label: '',
        sortable: false,
        filterable: false,
        render: actionButtons,
      },
    )
    return cols
  }, [actionButtons, anyGrouped, rows, selected, toggleAll, toggleOne])

  if (error && !rows) {
    return (
      <div className="od-libraries-react">
        <PageStatus error={error} errorMessage="Unable to load libraries." />
        <Button type="button" className="od-btn--secondary" onClick={() => void reload()}>
          Retry loading libraries
        </Button>
      </div>
    )
  }

  if (!rows) {
    return <p className="od-admin-lede">Loading libraries…</p>
  }

  const n = selectedList.length
  const activeRows = rows.filter(isScanActive)
  const libraryCount = rows.length

  return (
    <div className="od-libraries-react">
      {activeRows.length ? (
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
      ) : null}
      <div className="od-libraries-bar">
        {managementActions}
        <button type="button" className="od-cbtn" onClick={() => setDrawer({ library: null })}>
          Scan…
        </button>
        <MenuButton
          label="Add library"
          className="od-btn od-btn--accent od-libraries-bar__add"
          items={[
            { label: 'Add one library', onSelect: () => setAddMode('one') },
            {
              label: 'Add many — scan a folder for libraries',
              onSelect: () => setAddMode('propose'),
            },
            { label: 'Add many — import CSV / JSON', onSelect: () => setAddMode('import') },
          ]}
        >
          + Add library ▾
        </MenuButton>
      </div>
      {addMode ? (
        <section
          className="od-admin-panel od-libraries-add"
          id={
            addMode === 'propose'
              ? 'propose-leaf'
              : addMode === 'import'
                ? 'import-leaf'
                : 'add-library'
          }
          aria-label={addMode === 'one' ? 'Add one library' : 'Add many libraries'}
        >
          <div className="od-libraries-add__close">
            <button type="button" className="od-cbtn" onClick={() => setAddMode(null)}>
              Close
            </button>
          </div>
          {addMode === 'one' ? (
            <CreateLibraryForm
              onCreated={() => {
                setAddMode(null)
                void reload()
              }}
            />
          ) : null}
          {addMode === 'propose' ? <ProposeLeafLibraries /> : null}
          {addMode === 'import' ? <ImportLeafLibraries /> : null}
        </section>
      ) : null}
      {children}
      <LibrariesTrailSummary
        libraryCount={libraryCount}
        totalGames={totalGames}
        totalUnmatched={totalUnmatched}
        platforms={platforms}
        platformFilter={platformFilter}
        onPlatformFilter={setPlatformFilter}
      />
      {n > 0 ? (
        <div className="od-libraries-toolbar">
          <div className="od-libraries-batch-bar" id="odLibrariesBatchBarReact">
            <div className="od-libraries-batch-bar__inner">
              <span className="od-libraries-batch-bar__count">
                {n === 1 ? '1 selected' : `${n} selected`}
              </span>
              <button type="button" className="od-cbtn" onClick={() => void batchScan()}>
                Scan
              </button>
              <button type="button" className="od-cbtn" onClick={openBatchEdit}>
                Edit
              </button>
              <button
                type="button"
                className="od-cbtn od-cbtn--danger"
                onClick={() => askDelete(selectedList.map((r) => ({ uuid: r.uuid, name: r.name })))}
              >
                Delete
              </button>
              <button
                type="button"
                className="od-cbtn"
                onClick={() => setGroupTargets(selectedList)}
              >
                Group
              </button>
              <button type="button" className="od-cbtn" onClick={() => setSelected(new Set())}>
                Clear
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <DataTable
        caption="Libraries"
        scrollLabel="Libraries table"
        rows={visibleRows}
        getRowKey={(lib) => lib.uuid}
        columns={columns}
        toolbar={false}
        columnFilters
        showCount={false}
        dense
        emptyMessage="No libraries yet. Use + Add library to create one."
        initialSort={{ key: 'name', dir: 'asc' }}
      />

      {drawer ? (
        <ScanDrawer
          library={drawer.library}
          onClose={() => setDrawer(null)}
          onStarted={() => void reload()}
        />
      ) : null}
      <ScanConflictModal
        open={conflictOpen}
        busy={Boolean(busyKey)}
        onChoose={onConflictChoose}
        onClose={onConflictClose}
      />

      {groupTargets ? (
        <GroupDialog
          key={groupTargets.map((lib) => lib.uuid).join(',')}
          targets={groupTargets}
          existingNames={existingGroups}
          busy={groupBusy}
          onClose={() => setGroupTargets(null)}
          onSave={(name) => void saveGroup(name)}
        />
      ) : null}
      <BatchLibraryEditModal
        targets={editTargets}
        onClose={() => setEditTargets(null)}
        onApplied={() => {
          setSelected(new Set())
          void reload()
        }}
      />
      <DeleteLibrariesModal
        targets={deleteTargets}
        onClose={() => setDeleteTargets(null)}
        onDeleted={onLibrariesDeleted}
      />
    </div>
  )
}
