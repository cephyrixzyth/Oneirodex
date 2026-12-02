import { useEffect } from 'react'

import { Button, PageStatus } from '@oneirodex/ui'
import { useLocation } from 'react-router-dom'
import { AdminLink } from '../components/AdminLink'
import { Page } from '../components/Page'
import { ScanConflictModal } from '../components/ScanConflictModal'
import { ServerFolderBrowser } from '../components/ServerFolderBrowser'
import { ScanForm } from './ScanForm'
import './ScanControlsPage.css'
import { useScanControls } from './useScanControls'

export function ScanControlsPage() {
  const { hash, search } = useLocation()
  const activeTab = new URLSearchParams(search).get('active_tab')
  const controls = useScanControls()
  const manualOnly = activeTab === 'manual' || hash === '#manual-identify'
  const {
    libraries,
    libraryUuid,
    rootId,
    setRootId,
    folder,
    setFolder,
    manualRows,
    manualBusy,
    manualError,
    manualStatus,
    manualListed,
    manualConflictOpen,
    setManualConflictOpen,
    linkPath,
    setLinkPath,
    linkQuery,
    setLinkQuery,
    linkHits,
    setLinkHits,
    linkSelected,
    setLinkSelected,
    linkBusy,
    linkSearching,
    linkError,
    setLinkError,
    linkStatus,
    setLinkStatus,
    loading,
    loadError,
    setRevision,
    browseOpen,
    setBrowseOpen,
    conflictOpen,
    scanning,
    onConflictChoose,
    onConflictClose,
    invalidateManualPreview,
    listManualCandidates,
    chooseManualConflict,
    searchExistingGames,
    linkExistingGame,
  } = controls
  useEffect(() => {
    // Wait for the scan controls data to settle before scrolling. The admin
    // shell is its own scroll container; while the loading state is active its
    // maximum scroll range is too short to bring Manual Identify into view.
    if (loading) return
    const sectionId = hash.slice(1) || (activeTab === 'manual' ? 'manual-identify' : '')
    if (!['automatic-scan', 'manual-identify'].includes(sectionId)) return
    const target = document.getElementById(sectionId)
    if (!target) return

    const frame = window.requestAnimationFrame(() => {
      target.scrollIntoView?.({
        block: 'start',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      })
      target.focus({ preventScroll: true })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [activeTab, hash, loading])

  return (
    <Page
      className="od-scan-controls-page"
      title={manualOnly ? 'Manual identify' : 'Scan'}
      lede={
        manualOnly
          ? 'List folders or game files a scan could not match and identify them by hand.'
          : 'Start or schedule a scan.'
      }
    >
      <PageStatus
        loading={loading}
        loadingMessage="Loading libraries and scan locations…"
        error={loadError || null}
      />
      {loadError ? (
        <Button onClick={() => setRevision((value) => value + 1)}>
          Retry loading scan controls
        </Button>
      ) : null}
      {!loading && !loadError && libraries.length === 0 ? (
        <section
          className="od-admin-panel od-scan-controls__empty"
          aria-labelledby="scan-no-libraries"
        >
          <div>
            <h2 id="scan-no-libraries">No libraries yet</h2>
            <p>Add a library before starting automatic or manual scans.</p>
          </div>
          <AdminLink className="od-btn od-btn--secondary" to="/libraries">
            Create your first library
          </AdminLink>
        </section>
      ) : null}
      {manualOnly ? (
        <ScanForm controls={controls} mode="target" id="manual-target">
          <h2>What to identify</h2>
          <p className="od-admin-lede">
            Pick a library and folder, then list the games in it to identify by hand.
          </p>
        </ScanForm>
      ) : (
        <ScanForm controls={controls} id="automatic-scan">
          <h2>Automatic scan</h2>
          <p className="od-admin-lede">
            Choose a library and location, then start or schedule a scan.
          </p>
        </ScanForm>
      )}
      <section
        id="manual-identify"
        className="od-admin-panel od-scan-controls__manual"
        tabIndex={-1}
        aria-labelledby="od-manual-identify-title"
      >
        <h2 id="od-manual-identify-title">Manual identify</h2>
        <p className="od-admin-lede">
          When no scan is running, list folders or supported game files to identify. If a scan is
          already running, this action queues the manual scan using the selected scan options.
        </p>
        <Button
          type="button"
          onClick={() => void listManualCandidates()}
          disabled={loading || Boolean(loadError) || !libraryUuid || !rootId || manualBusy}
        >
          {manualBusy ? 'Listing games…' : 'List games to identify'}
        </Button>
        {manualError ? (
          <>
            <PageStatus error={manualError} />
            {manualError.toLowerCase().includes('write permissions') ? (
              <p className="od-admin-hint">
                Manual identification needs write access to the selected game folders when local
                metadata files are enabled. Grant Oneirodex write access or turn off “Write metadata
                file on manual ID” in Server Settings.{' '}
                <AdminLink to="/admin/new_server_settings">Open Server Settings</AdminLink>
              </p>
            ) : null}
          </>
        ) : null}
        {manualStatus ? <PageStatus announcement="status">{manualStatus}</PageStatus> : null}
        {manualListed && manualRows.length === 0 ? (
          <PageStatus announcement="status" className="od-admin-lede">
            No games were found in this folder.
          </PageStatus>
        ) : null}
        {manualRows.length ? (
          <div
            className="od-admin-table-wrap od-scan-controls__manual-results"
            role="region"
            tabIndex={0}
            aria-label="Manual identification candidates; scroll horizontally to see all columns"
          >
            <table className="od-data-table">
              <caption className="od-scan-controls__manual-caption">
                Games available for manual identification
              </caption>
              <thead>
                <tr>
                  <th scope="col">Game name</th>
                  <th scope="col">Location</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {manualRows.map((row) => {
                  const params = new URLSearchParams({
                    full_disk_path: row.full_path,
                    library_uuid: libraryUuid,
                  })
                  return (
                    <tr key={row.full_path}>
                      <th scope="row">{row.name}</th>
                      <td>
                        <span title={row.full_path}>{row.full_path}</span>
                      </td>
                      <td>
                        <AdminLink className="od-cbtn" to={`/add_game_manual?${params}`}>
                          Identify
                        </AdminLink>{' '}
                        <Button
                          type="button"
                          className="od-btn--secondary"
                          onClick={() => {
                            setLinkPath(row.full_path)
                            setLinkQuery(row.name)
                            setLinkHits([])
                            setLinkSelected(null)
                            setLinkError('')
                            setLinkStatus('')
                          }}
                          disabled={Boolean(linkPath) || linkBusy}
                        >
                          Link existing game
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : null}
        {linkPath ? (
          <div className="od-admin-panel" aria-labelledby="od-link-existing-title">
            <h3 id="od-link-existing-title" className="od-admin-panel-title">
              Link folder to an existing game
            </h3>
            <p className="od-admin-lede">
              Selected folder: <code>{linkPath}</code>
            </p>
            <div className="od-admin-panel__toolbar">
              <label className="od-admin-field">
                Search existing games
                <input
                  className="od-admin-input"
                  value={linkQuery}
                  onChange={(event) => {
                    setLinkQuery(event.target.value)
                    setLinkHits([])
                    setLinkSelected(null)
                    setLinkStatus('')
                  }}
                  disabled={linkSearching || linkBusy}
                  maxLength={100}
                />
              </label>
              <Button
                type="button"
                className="od-btn--secondary"
                onClick={() => void searchExistingGames()}
                disabled={!linkQuery.trim() || linkSearching || linkBusy}
              >
                {linkSearching ? 'Searching…' : 'Search existing games'}
              </Button>
            </div>
            {linkError ? (
              <PageStatus error={linkError} errorMessage="Unable to link this folder." />
            ) : null}
            {linkStatus ? <PageStatus announcement="status">{linkStatus}</PageStatus> : null}
            {linkHits.length ? (
              <div role="group" aria-label="Existing game search results">
                {linkHits.map((game) => (
                  <Button
                    key={game.uuid}
                    type="button"
                    className={
                      linkSelected?.uuid === game.uuid ? 'od-btn--accent' : 'od-btn--secondary'
                    }
                    aria-pressed={linkSelected?.uuid === game.uuid}
                    onClick={() => setLinkSelected(game)}
                    disabled={linkBusy}
                  >
                    {game.name}
                    {game.full_disk_path ? ` · ${game.full_disk_path}` : ''}
                  </Button>
                ))}
              </div>
            ) : null}
            <div className="od-admin-panel__toolbar">
              <Button
                type="button"
                variant="primary"
                onClick={() => void linkExistingGame()}
                disabled={!linkSelected || linkBusy}
              >
                {linkBusy ? 'Linking…' : 'Link selected game'}
              </Button>
              <Button
                type="button"
                className="od-btn--secondary"
                onClick={() => {
                  setLinkPath('')
                  setLinkHits([])
                  setLinkSelected(null)
                  setLinkError('')
                  setLinkStatus('')
                }}
                disabled={linkBusy}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
        {!linkPath && linkStatus ? (
          <PageStatus announcement="status">{linkStatus}</PageStatus>
        ) : null}
      </section>
      <ServerFolderBrowser
        open={browseOpen}
        onClose={() => setBrowseOpen(false)}
        title="Choose a scan folder"
        initialRootId={rootId}
        initialPath={folder}
        onSelect={({ root, relativePath }) => {
          invalidateManualPreview()
          setRootId(root.id)
          setFolder(relativePath)
        }}
      />
      <ScanConflictModal
        open={conflictOpen}
        busy={scanning}
        onChoose={onConflictChoose}
        onClose={onConflictClose}
      />
      <ScanConflictModal
        open={manualConflictOpen}
        busy={manualBusy}
        onChoose={chooseManualConflict}
        onClose={() => {
          if (!manualBusy) setManualConflictOpen(false)
        }}
        title="Scan in progress"
        lede="A scan is already running. List games when it finishes, queue this manual scan, or force a parallel scan."
      />
    </Page>
  )
}
