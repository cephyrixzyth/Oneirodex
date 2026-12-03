import { useEffect, useState } from 'react'
import { Button, PageStatus, DataTable } from '@oneirodex/ui'
import { Page } from '../components/Page'
import { getJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'
import { AmbientLightingPanel } from '../components/AmbientLightingPanel'
import { FeaturePreferencesPanel } from '../components/FeaturePreferencesPanel'

const API = '/api/admin/features/settings'
type ScannerStatus = {
  enabled: boolean
  block_on_hit: boolean
  heuristics: { enabled: boolean; block_on_match: boolean }
  clamav: { reachable: boolean; version?: string; error?: string }
  settings: { socket_configured: boolean; host?: string; port?: number | string }
}
export function FeaturesPage() {
  const [process, setProcess] = useState<any[]>([])
  const [scanner, setScanner] = useState<ScannerStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadFailed(false)
    setError('')
    getJson(API)
      .then((data) => {
        if (cancelled) return
        if (!Array.isArray(data.process) || !data.scanner?.clamav || !data.scanner?.heuristics)
          throw new Error('Feature status returned an invalid response.')
        setProcess(data.process)
        setScanner(data.scanner)
      })
      .catch((err) => {
        if (!cancelled) {
          setError(errorText(err))
          setLoadFailed(true)
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reload])
  return (
    <Page
      title="Modules"
      lede="Choose household preferences and review which product modules are available."
    >
      <PageStatus
        loading={loading}
        loadingMessage="Loading feature settings…"
        error={error || null}
      />
      {loadFailed ? (
        <Button onClick={() => setReload((value) => value + 1)}>Retry loading settings</Button>
      ) : null}
      <FeaturePreferencesPanel
        keys={['enable_malware_scan']}
        title="Module preferences"
        hint="Process settings may override module preferences. Each other module is switched on its own page: the Arr module and the challenge solver in Connections › Downloads, AI assist in Connections › Plugins & AI, Attract mode in Experience › Attract, updates and extras folders in Libraries › Rules, and the child voice lobby in Members › Community."
      />
      {process.length ? (
        <section className="od-admin-panel" aria-labelledby="feature-process-title">
          <h2 id="feature-process-title">Process settings</h2>
          <p className="od-admin-hint">
            These settings are read-only here. Update the deployment environment and restart to
            change them. Authentication and safety-sensitive features require explicit
            configuration.
          </p>
          <DataTable
            caption="Product module availability"
            scrollLabel="Process feature settings table"
            rows={process}
            getRowKey={(row) => row.key}
            columns={[
              {
                key: 'label',
                label: 'Module',
                render: (row) => (
                  <>
                    {row.label}
                    {row.opt_in ? ' (opt-in)' : ''}
                    {row.help ? <p className="od-admin-hint">{row.help}</p> : null}
                  </>
                ),
              },
              { key: 'key', label: 'Process flag', render: (row) => <code>{row.key}</code> },
              { key: 'on', label: 'State', render: (row) => (row.on ? 'On' : 'Off') },
            ]}
          />
        </section>
      ) : null}
      <AmbientLightingPanel />
      {scanner ? (
        <section className="od-admin-panel" aria-labelledby="feature-scanner-title">
          <h2 id="feature-scanner-title">Malware scanner</h2>
          <dl>
            <dt>Module</dt>
            <dd>{scanner.enabled ? 'Enabled' : 'Disabled'}</dd>
            <dt>Block on hit</dt>
            <dd>{scanner.block_on_hit ? 'On' : 'Off'}</dd>
            <dt>Filename heuristics</dt>
            <dd>
              {scanner.heuristics.enabled ? 'Enabled' : 'Disabled'}; block on match:{' '}
              {scanner.heuristics.block_on_match ? 'On' : 'Off'}
            </dd>
            <dt>ClamAV</dt>
            <dd>
              {scanner.clamav.reachable
                ? `Reachable ${scanner.clamav.version || ''}`
                : 'Unavailable'}
            </dd>
            <dt>Connection</dt>
            <dd>
              {scanner.settings.socket_configured
                ? 'Local socket configured'
                : `${scanner.settings.host || 'Not configured'}:${scanner.settings.port || ''}`}
            </dd>
          </dl>
          {scanner.clamav.error ? <p className="od-admin-hint">{scanner.clamav.error}</p> : null}
          <p className="od-admin-hint">
            Filename heuristics do not establish malware certainty. ClamAV provides signature scans.
            Blocking skips files or folders when a heuristic warns or ClamAV finds a hit.
          </p>
        </section>
      ) : null}
    </Page>
  )
}
