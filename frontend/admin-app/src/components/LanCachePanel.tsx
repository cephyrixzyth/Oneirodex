import { useEffect, useState } from 'react'
import { PageStatus } from '@oneirodex/ui'
import { getJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'
import { CollapsibleAdminCard } from './CollapsibleAdminCard'
import { formatBytes } from './opsFormat'

interface Summary {
  set_up: boolean
  folder: string
  read_at: string | null
  services: {
    service: string
    stored_bytes: number
    served_bytes: number
    last_used_at: string
  }[]
}

/** System › Server: what a LanCache on the network saved, read from its log. */
export function LanCachePanel() {
  const [data, setData] = useState<Summary | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    getJson('/api/admin/lan-cache')
      .then((body: Summary) => setData(body))
      .catch((cause) => setError(errorText(cause) || 'Could not load the download cache.'))
  }, [])

  return (
    <CollapsibleAdminCard title="LAN download cache">
      <PageStatus error={error || null} loading={!data && !error} loadingMessage="Loading…" />
      {data && !data.set_up ? (
        <p className="od-admin-muted">
          If you run LanCache, give the Oneirodex container read-only access to its log folder at{' '}
          <code>{data.folder}</code>. This page then shows what the cache saved, and Steam games the
          cache has seen are marked for members.
        </p>
      ) : null}
      {data?.set_up ? (
        <>
          <p className="od-admin-muted">
            {data.read_at
              ? `Log last read ${new Date(data.read_at).toLocaleString()}.`
              : 'The log has not been read yet. It is read every few minutes.'}
          </p>
          {data.services.length ? (
            <table className="od-admin-table" aria-label="Download cache by service">
              <thead>
                <tr>
                  <th scope="col">Service</th>
                  <th scope="col">Sent from the cache</th>
                  <th scope="col">Fetched from the internet</th>
                  <th scope="col">Last used</th>
                </tr>
              </thead>
              <tbody>
                {data.services.map((row) => (
                  <tr key={row.service}>
                    <td>{row.service}</td>
                    <td>{formatBytes(row.served_bytes)}</td>
                    <td>{formatBytes(row.stored_bytes)}</td>
                    <td>{new Date(row.last_used_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </>
      ) : null}
    </CollapsibleAdminCard>
  )
}
