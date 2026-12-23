import { useCallback, useEffect, useState, type FormEvent } from 'react'

import { getJson, putJson } from '../api/adminApi'
import { useAdminDocumentTitle } from '../components/Page'
import { CreateUserForm } from '../components/CreateUserForm'
import { DataTable } from '../components/DataTable'
import { Button, PageStatus } from '@oneirodex/ui'
import { MetricStrip } from '../components/opsWidgets'
import { PM_IGNORE } from '../components/formIgnore'
import { errorText } from '../utils/errorText'
import { showToast } from '../utils/toast'

import { Page } from '../components/Page'

const ROLES = ['user', 'librarian', 'child', 'admin']
/** Age limits offered for child accounts (INSP-17); '' means no limit. */
const AGE_LIMITS = ['', '3', '6', '7', '10', '12', '13', '15', '16', '17', '18']

interface AdminUser {
  id: string
  name: string
  email?: string
  role: string
  state?: boolean
  is_email_verified?: boolean
}

/** Roster counts for the metric strip (GT-C2). Pure so it can be tested directly. */
export function summarizeUsers(users: unknown) {
  const rows: AdminUser[] = Array.isArray(users) ? users : []
  const admins = rows.filter((u) => u.role === 'admin').length
  const inactive = rows.filter((u) => !u.state).length
  const unverified = rows.filter((u) => !u.is_email_verified).length
  return { total: rows.length, admins, inactive, unverified }
}

function UserEditor({
  user,
  onClose,
  onSaved,
}: {
  user: AdminUser
  onClose?: () => void
  onSaved?: () => void
}) {
  const [role, setRole] = useState(user.role)
  const [maxAge, setMaxAge] = useState('')
  const [hideUnrated, setHideUnrated] = useState(false)
  // 'loading' blocks Save; after 'failed' the age fields are only sent once
  // edited, so a role-only save cannot clear a limit that never loaded.
  const [ageState, setAgeState] = useState<'loading' | 'loaded' | 'failed'>('loading')
  const [ageTouched, setAgeTouched] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    getJson(`/admin/api/user/${user.id}`)
      .then((data) => {
        if (!live) return
        setMaxAge(data?.max_age == null ? '' : String(data.max_age))
        setHideUnrated(Boolean(data?.hide_unrated))
        setAgeState('loaded')
      })
      .catch(() => {
        // The role editor still works; the age fields just start empty.
        if (live) setAgeState('failed')
      })
    return () => {
      live = false
    }
  }, [user.id])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const body: Record<string, unknown> = { role }
      if (role === 'child' && (ageState === 'loaded' || ageTouched)) {
        body.max_age = maxAge === '' ? null : Number(maxAge)
        body.hide_unrated = maxAge !== '' && hideUnrated
      }
      await putJson(`/admin/api/user/${user.id}`, body)
      showToast(`Saved ${user.name}.`, 'success')
      onSaved?.()
      onClose?.()
    } catch (err) {
      setError(errorText(err) || 'Could not save that account.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="od-admin-panel" data-form-type="other" onSubmit={handleSubmit}>
      <h2>Edit {user.name}</h2>
      {error ? <PageStatus error={error} /> : null}
      <label className="od-admin-field">
        Role
        <select
          className="od-admin-input"
          value={role}
          onChange={(event) => setRole(event.target.value)}
          {...PM_IGNORE}
        >
          {ROLES.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
      </label>
      {role === 'child' ? (
        <>
          <label className="od-admin-field">
            Age limit
            <select
              className="od-admin-input"
              value={maxAge}
              onChange={(event) => {
                setMaxAge(event.target.value)
                setAgeTouched(true)
              }}
              {...PM_IGNORE}
            >
              {AGE_LIMITS.map((age) => (
                <option key={age || 'none'} value={age}>
                  {age ? `Up to ${age}` : 'No age limit'}
                </option>
              ))}
            </select>
          </label>
          <p className="od-admin-lede">
            Uses the strictest age rating a game has (PEGI, ESRB, USK, CERO and others from IGDB,
            and Steam&apos;s age gate).
          </p>
          <label className="od-admin-check">
            <input
              type="checkbox"
              checked={hideUnrated}
              disabled={maxAge === ''}
              onChange={(event) => {
                setHideUnrated(event.target.checked)
                setAgeTouched(true)
              }}
            />
            Also hide games with no age rating
          </label>
        </>
      ) : null}
      <div className="od-admin-actions-row">
        <Button type="submit" disabled={busy || ageState === 'loading'}>
          Save
        </Button>
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  )
}

export function UsersPage() {
  useAdminDocumentTitle('Users')
  const [users, setUsers] = useState<AdminUser[]>([])
  const [error, setError] = useState<unknown>(null)
  // Distinct from "empty" on purpose — the old copy said "Loading or no users",
  // which left an admin unable to tell a slow request from an empty household.
  const [loading, setLoading] = useState(true)
  const [editing, setEditing] = useState<AdminUser | null>(null)

  const load = useCallback(() => {
    setLoading(true)
    setError(null)
    getJson('/admin/api/users')
      .then((data) => setUsers(Array.isArray(data.users) ? data.users : []))
      .catch((err) => setError(err))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const counts = summarizeUsers(users)

  return (
    <Page
      title="Users & access"
      lede={
        <>
          Household accounts from <code>/admin/api/users</code>. Change a member&apos;s role here.
        </>
      }
    >
      <CreateUserForm onCreated={load} title="Create user" />

      <PageStatus error={error} errorMessage="Unable to load users." onRetry={load} />

      {!error && !loading ? (
        <MetricStrip
          label="Roster"
          items={[
            {
              id: 'total',
              label: 'Accounts',
              value: counts.total,
              hint: 'in household',
              tone: 'info',
            },
            {
              id: 'admins',
              label: 'Admins',
              value: counts.admins,
              hint: 'full access',
              tone: 'info',
            },
            {
              id: 'inactive',
              label: 'Inactive',
              value: counts.inactive,
              hint: 'cannot sign in',
              tone: counts.inactive > 0 ? 'warning' : 'good',
            },
            {
              id: 'unverified',
              label: 'Unverified',
              value: counts.unverified,
              hint: 'email pending',
              tone: counts.unverified > 0 ? 'warning' : 'good',
            },
          ]}
        />
      ) : null}

      <PageStatus loading={loading} loadingMessage="Loading accounts…" />

      {editing ? (
        <UserEditor
          key={editing.id}
          user={editing}
          onClose={() => setEditing(null)}
          onSaved={load}
        />
      ) : null}

      {!loading && !error && users.length === 0 ? (
        <p className="od-empty">No accounts yet. Create a user above, or send an invite.</p>
      ) : null}

      {users.length > 0 ? (
        <DataTable
          columns={[
            { key: 'name', label: 'Name' },
            { key: 'email', label: 'Email' },
            { key: 'role', label: 'Role' },
            // Sort/filter on the word shown, so typing "yes" filters as expected.
            { key: 'state', label: 'Active', value: (u) => (u.state ? 'yes' : 'no') },
            {
              key: 'is_email_verified',
              label: 'Email verified',
              value: (u) => (u.is_email_verified ? 'yes' : 'no'),
            },
            {
              key: 'actions',
              label: 'Actions',
              sortable: false,
              filterable: false,
              render: (u) => (
                <Button aria-label={`Edit ${u.name} account`} onClick={() => setEditing(u)}>
                  Edit
                </Button>
              ),
            },
          ]}
          rows={users}
          getRowKey={(u) => u.id}
          caption="Household accounts"
          scrollLabel="Household accounts table"
          toolbar={false}
          columnFilters
          showCount={false}
          dense
          emptyMessage="No accounts yet."
        />
      ) : null}
    </Page>
  )
}
