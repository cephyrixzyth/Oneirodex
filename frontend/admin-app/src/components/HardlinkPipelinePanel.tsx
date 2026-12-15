import { CollapsibleAdminCard } from './CollapsibleAdminCard'
import { useEffect, useState } from 'react'
import { Button, PageStatus, confirmAction } from '@oneirodex/ui'
import { getJson, postJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'
import '../pages/ArrPage.css'

type Proposal = {
  name?: string
  source?: string
  dest?: string
  preview?: { would_succeed?: boolean; reasons?: string[] }
}

/**
 * Hardlink completed downloads into a library folder. It used to be a section
 * of the Arr page while the single-file hardlink tool lived on Storage; both
 * share the same environment gates, so they now sit together under
 * Connections › Downloads › Storage / hardlinks.
 */
export function HardlinkPipelinePanel() {
  const [moduleOn, setModuleOn] = useState<boolean | null>(null)
  const [pipelineEnabled, setPipelineEnabled] = useState(false)
  const [helpersEnabled, setHelpersEnabled] = useState(false)
  const [applyAllowed, setApplyAllowed] = useState(false)
  const [hardlinkDest, setHardlinkDest] = useState('')
  const [proposals, setProposals] = useState<Proposal[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let cancelled = false
    setError('')
    getJson('/api/arr/module')
      .then(async (module: { enabled?: unknown }) => {
        if (cancelled) return
        const on = module?.enabled === true
        setModuleOn(on)
        if (!on) return
        const status = await getJson('/api/arr/status')
        if (cancelled) return
        setPipelineEnabled(Boolean(status?.hardlink_pipeline_enabled))
        setHelpersEnabled(Boolean(status?.hardlink_helpers_enabled))
        setApplyAllowed(Boolean(status?.hardlink_apply_allowed))
      })
      .catch((err) => {
        if (!cancelled) setError(errorText(err) || 'Unable to load the hardlink pipeline status.')
      })
    return () => {
      cancelled = true
    }
  }, [reload])

  async function run(label: string, work: () => Promise<void>, failure: string) {
    if (busy) return
    setBusy(true)
    setError('')
    setMessage(label)
    try {
      await work()
    } catch (err) {
      setMessage('')
      setError(errorText(err) || failure)
    } finally {
      setBusy(false)
    }
  }

  function previewHardlinks() {
    const dest = hardlinkDest.trim()
    if (!dest) {
      setError('Choose an existing library destination directory.')
      return
    }
    void run(
      'Previewing completed downloads…',
      async () => {
        const data = await postJson('/api/arr/hardlink/preview', { library_dest_dir: dest })
        if (!Array.isArray(data.proposals))
          throw new Error('Hardlink preview returned an invalid proposal list.')
        setProposals(data.proposals)
        setApplyAllowed(Boolean(data.apply_allowed))
        setMessage(
          `${data.count || data.proposals.length} completed download(s) previewed. No files were changed.`,
        )
      },
      'Unable to preview hardlinks.',
    )
  }

  async function applyHardlinks() {
    const safeCount = proposals.filter((item) => item.preview?.would_succeed).length
    if (!safeCount) {
      setError('Preview must contain at least one allowed proposal before applying.')
      return
    }
    if (!applyAllowed) {
      setError('Hardlink apply is disabled by the current environment gates.')
      return
    }
    if (
      !(await confirmAction({
        title: `Create ${safeCount} hardlink${safeCount === 1 ? '' : 's'}?`,
        body: 'This writes links into the selected library folder. Only previewed, successful proposals will be applied; verify every source and destination before continuing.',
        confirmLabel: 'Apply hardlinks',
        tone: 'danger',
      }))
    )
      return
    void run(
      'Applying previewed hardlinks…',
      async () => {
        const result = await postJson('/api/arr/hardlink/apply', { proposals, only_ok: true })
        setProposals([])
        setMessage(
          `Hardlink operation finished: ${result.applied?.length || 0} applied, ${result.skipped?.length || 0} skipped.`,
        )
      },
      'Unable to apply hardlinks.',
    )
  }

  const disabled = busy || !moduleOn
  return (
    <CollapsibleAdminCard
      title="Hardlink completed downloads"
      className="od-arr__panel"
      headingId="od-arr-hardlink-title"
    >
      <p className="od-admin-hint">
        Preview completed qBittorrent downloads in a library folder. Preview is read-only; Apply
        requires the pipeline, helper and apply gates.
      </p>
      <PageStatus error={error || null} />
      {error && moduleOn === null ? (
        <Button onClick={() => setReload((value) => value + 1)}>Retry hardlink status</Button>
      ) : null}
      {message ? (
        <PageStatus announcement="status" className="od-admin-hint">
          {message}
        </PageStatus>
      ) : null}
      {moduleOn === false ? (
        <p className="od-admin-hint">
          Needs the Arr module. Turn it on in Arr module and indexers above.
        </p>
      ) : null}
      {moduleOn ? (
        <>
          <p className="od-admin-hint">
            Pipeline: {pipelineEnabled ? 'on' : 'off'} · Hardlink helpers:{' '}
            {helpersEnabled ? 'on' : 'off'} · Apply: {applyAllowed ? 'allowed' : 'off'}
          </p>
          <label className="od-admin-field">
            Library destination directory
            <input
              className="od-admin-input"
              value={hardlinkDest}
              onChange={(event) => {
                setHardlinkDest(event.target.value)
                setProposals([])
              }}
              disabled={disabled}
              placeholder="/storage/games/Library"
            />
          </label>
          <div className="od-admin-actions-row">
            <Button
              disabled={disabled || !pipelineEnabled || !helpersEnabled}
              onClick={previewHardlinks}
            >
              Preview hardlinks
            </Button>
            <Button
              variant="danger"
              disabled={disabled || !proposals.length || !applyAllowed}
              onClick={() => void applyHardlinks()}
            >
              Apply allowed proposals…
            </Button>
          </div>
          {proposals.length ? (
            <div className="od-admin-table-wrap">
              <table className="od-data-table">
                <caption>Read-only hardlink preview</caption>
                <thead>
                  <tr>
                    <th scope="col">Download</th>
                    <th scope="col">Source</th>
                    <th scope="col">Destination</th>
                    <th scope="col">Preview</th>
                  </tr>
                </thead>
                <tbody>
                  {proposals.map((item, index) => (
                    <tr key={`${item.name}-${index}`}>
                      <th scope="row">{item.name || `Download ${index + 1}`}</th>
                      <td className="od-arr__url">{item.source || '—'}</td>
                      <td className="od-arr__url">{item.dest || '—'}</td>
                      <td>
                        {item.preview?.would_succeed
                          ? 'Ready'
                          : (item.preview?.reasons || ['Not ready']).join('; ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {!applyAllowed ? (
            <p className="od-arr__warning" role="note">
              Hardlink apply is disabled by environment safety gates. No files will be changed from
              this page.
            </p>
          ) : null}
        </>
      ) : null}
    </CollapsibleAdminCard>
  )
}
