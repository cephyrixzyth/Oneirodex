import { Button, PageStatus } from '@oneirodex/ui'
import type { FormEvent, ReactNode } from 'react'
import { ScanOptionsFields } from './ScanOptionsFields'
import type { Schedule, useScanControls } from './useScanControls'

type Controls = ReturnType<typeof useScanControls>

/**
 * The scan form shared by the Library page's scan drawer and Manual identify.
 *
 * `target` shows only what to scan (library, layout, location, folder) — the
 * part Manual identify needs. `full` adds matching / upkeep options, the
 * repeat schedule and the start button. `hideLibrary` drops the library
 * picker when the caller already chose one (a row's Scan button).
 */
export function ScanForm({
  controls,
  mode = 'full',
  hideLibrary = false,
  id,
  className = 'od-admin-panel od-scan-controls',
  children,
}: {
  controls: Controls
  mode?: 'full' | 'target'
  hideLibrary?: boolean
  id?: string
  className?: string
  children?: ReactNode
}) {
  const {
    libraries,
    roots,
    libraryUuid,
    setLibraryUuid,
    rootId,
    setRootId,
    folder,
    setFolder,
    scanMode,
    setScanMode,
    removeMissing,
    setRemoveMissing,
    downloadImages,
    setDownloadImages,
    updateExtras,
    setUpdateExtras,
    fetchHltb,
    setFetchHltb,
    forceHltb,
    setForceHltb,
    recheckMatches,
    setRecheckMatches,
    retryUnmatched,
    setRetryUnmatched,
    proposeOnly,
    setProposeOnly,
    schedule,
    setSchedule,
    interval,
    setInterval,
    unit,
    setUnit,
    cron,
    setCron,
    loading,
    loadError,
    setBrowseOpen,
    scanning,
    scanError,
    clearScanError,
    submit,
    invalidateManualPreview,
    activeRoot,
  } = controls
  const full = mode === 'full'
  const onSubmit = full ? submit : (event: FormEvent) => event.preventDefault()
  return (
    <form id={id} className={className} onSubmit={onSubmit}>
      {children}
      {full && scanError ? <PageStatus error={scanError} /> : null}
      {hideLibrary ? null : (
        <label className="od-admin-field">
          Library
          <select
            className="od-admin-input"
            value={libraryUuid}
            onChange={(event) => {
              invalidateManualPreview()
              setLibraryUuid(event.target.value)
            }}
            required
            disabled={loading || Boolean(loadError) || scanning}
          >
            {libraries.map((library) => (
              <option key={library.uuid} value={library.uuid}>
                {library.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="od-admin-field">
        Game layout
        <select
          className="od-admin-input"
          value={scanMode}
          onChange={(event) => {
            invalidateManualPreview()
            setScanMode(event.target.value as typeof scanMode)
          }}
          disabled={scanning}
        >
          <option value="auto">Auto detect folders or files</option>
          <option value="folders">Game folders</option>
          <option value="files">Game files</option>
        </select>
      </label>
      <div className="od-scan-controls__root">
        <label className="od-admin-field">
          Scan location
          <select
            className="od-admin-input"
            value={rootId}
            onChange={(event) => {
              invalidateManualPreview()
              setRootId(event.target.value)
            }}
            required
            disabled={loading || scanning}
          >
            {roots.map((root) => (
              <option key={root.id} value={root.id} disabled={!root.exists || !root.read}>
                {root.label}
                {!root.exists || !root.read ? ' · unavailable' : ''}
              </option>
            ))}
          </select>
        </label>
        {activeRoot && (!activeRoot.exists || !activeRoot.read) ? (
          <p className="od-admin-hint od-scan-controls__root-status">
            {!activeRoot.exists ? 'Not mounted right now' : 'This location is not readable'}:{' '}
            {activeRoot.path}
          </p>
        ) : null}
      </div>
      <div className="od-admin-field od-scan-controls__folder">
        <label htmlFor="od-scan-folder">Folder inside scan location</label>
        <div className="od-scan-controls__folder-row">
          <input
            id="od-scan-folder"
            className="od-admin-input"
            value={folder}
            onChange={(event) => {
              invalidateManualPreview()
              setFolder(event.target.value)
            }}
            onClick={() => {
              // A click opens the folder picker so nobody has to type a path.
              if (activeRoot?.exists && activeRoot.read && !scanning) setBrowseOpen(true)
            }}
            placeholder="Click to choose a folder, or leave blank for the location root"
            disabled={scanning}
          />
          <Button
            type="button"
            className="od-btn--secondary"
            onClick={() => setBrowseOpen(true)}
            disabled={!activeRoot?.exists || !activeRoot.read || scanning}
          >
            Browse folders
          </Button>
        </div>
      </div>
      {full ? (
        <>
          <ScanOptionsFields
            disabled={scanning}
            {...{ retryUnmatched, setRetryUnmatched, recheckMatches, setRecheckMatches }}
            {...{ proposeOnly, setProposeOnly, removeMissing, setRemoveMissing }}
            {...{ downloadImages, setDownloadImages, updateExtras, setUpdateExtras }}
            {...{ fetchHltb, setFetchHltb, forceHltb, setForceHltb }}
          />
          <div className="od-scan-controls__schedule">
            <label className="od-admin-field">
              Repeat schedule
              <select
                className="od-admin-input"
                value={schedule}
                onChange={(event) => {
                  clearScanError()
                  setSchedule(event.target.value as Schedule)
                }}
                disabled={scanning}
              >
                <option value="">Once (no repeat)</option>
                <option value="8_hours">Every 8 hours</option>
                <option value="24_hours">Every 24 hours</option>
                <option value="48_hours">Every 48 hours</option>
                <option value="interval">Every N minutes or hours</option>
                <option value="cron">Cron expression (UTC)</option>
              </select>
            </label>
            {schedule === 'interval' ? (
              <div className="od-scan-controls__interval">
                <label className="od-admin-field">
                  Interval
                  <input
                    className="od-admin-input"
                    type="number"
                    min={1}
                    max={10080}
                    value={interval}
                    onChange={(event) => setInterval(Number(event.target.value))}
                    disabled={scanning}
                  />
                </label>
                <label className="od-admin-field">
                  Unit
                  <select
                    className="od-admin-input"
                    value={unit}
                    onChange={(event) => setUnit(event.target.value as typeof unit)}
                    disabled={scanning}
                  >
                    <option value="hours">Hours</option>
                    <option value="minutes">Minutes</option>
                  </select>
                </label>
              </div>
            ) : null}
            {schedule === 'cron' ? (
              <label className="od-admin-field">
                Cron expression (UTC)
                <input
                  className="od-admin-input"
                  value={cron}
                  onChange={(event) => {
                    clearScanError()
                    setCron(event.target.value)
                  }}
                  maxLength={64}
                  placeholder="0 */6 * * *"
                  required
                  disabled={scanning}
                />
              </label>
            ) : null}
          </div>
          <div className="od-scan-controls__actions">
            <Button
              type="submit"
              variant="primary"
              disabled={loading || Boolean(loadError) || !libraryUuid || !rootId || scanning}
            >
              {scanning ? 'Starting scan…' : schedule ? 'Start and schedule scan' : 'Start scan'}
            </Button>
          </div>
        </>
      ) : null}
    </form>
  )
}

export type { Schedule }
