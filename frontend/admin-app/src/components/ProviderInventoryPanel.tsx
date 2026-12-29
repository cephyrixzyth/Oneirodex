import { useEffect, useState } from 'react'
import { Button, PageStatus, tServer } from '@oneirodex/ui'
import { getJson } from '../api/adminApi'
import { AdminLink, isAdminAppPath } from './AdminLink'
import { integrationsHome } from '../pages/IntegrationsPage'

const INVENTORY_CATEGORY_ORDER = [
  'metadata',
  'artwork',
  'email',
  'auth',
  'support',
  'social',
  'rtc',
  'acquire',
  'ownership',
]

const INVENTORY_CATEGORY_LABELS: Record<string, string> = {
  metadata: 'Metadata',
  artwork: 'Artwork',
  email: 'Email',
  auth: 'Auth / SSO',
  support: 'Support',
  social: 'Social',
  rtc: 'Voice / RTC',
  acquire: 'Acquire',
  ownership: 'Ownership',
}

interface InventoryRow {
  id?: string
  name?: string
  category?: string
  status?: string
  configured?: boolean
  notes?: string
  settings_href?: string
  admin_href?: string
}

interface InventoryGroup {
  id: string
  label: string
  rows: InventoryRow[]
}

function groupInventoryByCategory(rows: InventoryRow[]): InventoryGroup[] {
  const groups = new Map<string, InventoryRow[]>()
  for (const row of rows) {
    const key = row.category || 'other'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(row)
  }
  const ordered = INVENTORY_CATEGORY_ORDER.filter((id) => groups.has(id)).map((id) => ({
    id,
    label: INVENTORY_CATEGORY_LABELS[id] || id,
    rows: groups.get(id)!,
  }))
  for (const [id, groupRows] of groups) {
    if (!INVENTORY_CATEGORY_ORDER.includes(id)) {
      ordered.push({ id, label: INVENTORY_CATEGORY_LABELS[id] || id, rows: groupRows })
    }
  }
  return ordered
}

function inventoryHref(row: InventoryRow): string {
  const href = row.settings_href || row.admin_href || '/admin/igdb_settings#providers'
  // The backend still names old Integrations hub anchors; go straight to the
  // page that holds that provider now.
  const [path, hash = ''] = href.split('#')
  return path === '/admin/integrations' ? integrationsHome(hash) : href
}

/**
 * Live status of every provider, with a link to its settings. Lived at the
 * bottom of the old Integrations hub; now a panel on Connections › Metadata.
 */
export function ProviderInventoryPanel() {
  const [inventory, setInventory] = useState<InventoryRow[] | null>(null)
  const [inventoryError, setInventoryError] = useState(false)
  const [inventoryReload, setInventoryReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setInventory(null)
    setInventoryError(false)
    getJson('/api/admin/integrations/inventory')
      .then((data) => {
        if (!controller.signal.aborted) {
          setInventory(Array.isArray(data?.integrations) ? data.integrations : [])
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setInventoryError(true)
        }
      })
    return () => controller.abort()
  }, [inventoryReload])

  const inventoryGroups = inventory ? groupInventoryByCategory(inventory) : []

  return (
    <>
      {!inventory && !inventoryError ? (
        <div className="od-admin-panel od-admin-inventory od-admin-panel--stacked">
          <PageStatus loading loadingMessage="Loading provider inventory…" />
        </div>
      ) : null}

      {inventory && inventory.length > 0 ? (
        <div className="od-admin-panel od-admin-inventory od-admin-panel--stacked">
          <h2>Provider inventory</h2>
          <p>Live status of every provider, with a link to its settings.</p>
          {inventoryGroups.map((group) => (
            <div key={group.id} className="od-admin-inventory__group">
              <h3 className="od-admin-inventory__category">{group.label}</h3>
              <ul className="od-admin-inventory__list" aria-label={`${group.label} integrations`}>
                {group.rows.map((row) => {
                  const href = inventoryHref(row)
                  return (
                    <li key={row.id || row.name}>
                      {isAdminAppPath(href) ? (
                        <AdminLink to={href}>{row.name}</AdminLink>
                      ) : (
                        <a href={href}>{row.name}</a>
                      )}
                      {' — '}
                      <span className="od-admin-inventory__status">
                        {row.status || (row.configured ? 'configured' : 'available')}
                      </span>
                      {row.notes ? (
                        <span className="od-admin-inventory__notes"> · {tServer(row.notes)}</span>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </div>
      ) : null}

      {inventory && inventory.length === 0 && !inventoryError ? (
        <div className="od-admin-panel od-admin-panel--stacked">
          <p>Provider inventory returned no rows — use the list above.</p>
        </div>
      ) : null}

      {inventoryError ? (
        <div className="od-admin-panel od-admin-panel--stacked">
          <PageStatus emptyMessage="Provider inventory unavailable — use the list above." />
          <Button onClick={() => setInventoryReload((value) => value + 1)}>
            Retry provider inventory
          </Button>
        </div>
      ) : null}
    </>
  )
}
