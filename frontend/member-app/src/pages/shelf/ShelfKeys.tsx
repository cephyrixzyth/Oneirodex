import { useState, type FormEvent, type InputHTMLAttributes } from 'react'
import { Button, confirmAction, copyText, useResource } from '@oneirodex/ui'
import {
  addKey,
  fetchKeys,
  removeKey,
  returnKey,
  showKey,
  takeKey,
  type SpareKey,
} from '../../api/shelf'
import { EmptyNote } from '../../components/EmptyNote'
import { PageStatus } from '../../components/PageStatus'
import { showToast } from '../../utils/toast'

const EMPTY = { title: '', store: 'Steam', key: '', note: '' }

function AddKey({ stores, onAdded }: { stores: string[]; onAdded: () => Promise<void> }) {
  const [draft, setDraft] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  async function add(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await addKey(draft)
      await onAdded()
      setDraft({ ...EMPTY, store: draft.store })
      showToast('Key added', 'success')
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  const input = (
    key: 'title' | 'key' | 'note',
    label: string,
    extra: InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <label>
      {label}
      <input
        type="text"
        autoComplete="off"
        {...extra}
        value={draft[key]}
        onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
      />
    </label>
  )

  return (
    <form className="od-thing-form od-myshelf__card" onSubmit={(event) => void add(event)}>
      {input('title', 'Game', { required: true, maxLength: 200 })}
      <label>
        Store
        <select
          value={draft.store}
          onChange={(event) => setDraft({ ...draft, store: event.target.value })}
        >
          {stores.map((store) => (
            <option key={store}>{store}</option>
          ))}
        </select>
      </label>
      {input('key', 'Key', { required: true, maxLength: 200, spellCheck: false })}
      {input('note', 'Note', { maxLength: 300, placeholder: 'Expires in March' })}
      <div className="od-thing-form__wide">
        <PageStatus inline error={error} />
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Adding…' : 'Add key'}
        </Button>
      </div>
    </form>
  )
}

function details(row: SpareKey) {
  return [
    row.store,
    row.note,
    row.added_by ? `added by ${row.added_by}` : null,
    row.taken
      ? `taken by ${row.taken_by_me ? 'you' : row.taken_by || 'a former member'} on ${new Date(
          row.taken_at || '',
        ).toLocaleDateString()}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Spare keys: everyone sees the titles, only the taker and the giver see a key. */
export function ShelfKeys() {
  const { data, loading, error, reload } = useResource(['spare-keys'], fetchKeys)
  const [secrets, setSecrets] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<unknown>(null)

  async function run(work: () => Promise<unknown>) {
    setBusy(true)
    setFailure(null)
    try {
      await work()
    } catch (err) {
      setFailure(err)
    } finally {
      // Somebody else may have changed the list, which is also why it failed.
      await reload()
      setBusy(false)
    }
  }

  const reveal = (id: number, secret: string) =>
    setSecrets((current) => ({ ...current, [id]: secret }))
  const hide = (id: number) =>
    setSecrets(({ [id]: _gone, ...rest }) => rest as Record<number, string>)

  async function take(row: SpareKey) {
    const confirmed = await confirmAction({
      title: `Take the key for ${row.title}?`,
      body: ['The others will see that you took it.'],
      confirmLabel: 'Take key',
    })
    if (confirmed) await run(async () => reveal(row.id, await takeKey(row.id)))
  }

  async function remove(row: SpareKey) {
    const confirmed = await confirmAction({
      title: `Remove the key for ${row.title}?`,
      body: [row.taken ? 'Whoever took it can no longer look it up here.' : 'The key is deleted.'],
      confirmLabel: 'Remove key',
    })
    if (confirmed) await run(() => removeKey(row.id))
  }

  async function copy(secret: string) {
    const copied = await copyText(secret)
    showToast(copied ? 'Key copied' : 'Select the key and copy it', copied ? 'success' : 'error')
  }

  const list = (rows: SpareKey[]) => (
    <ul className="od-thing-list">
      {rows.map((row) => (
        <li key={row.id} className="od-thing-row">
          <div>
            <strong>{row.title}</strong>
            <span className="od-myshelf__quiet od-myshelf__line">{details(row)}</span>
            {secrets[row.id] ? (
              <code className="od-myshelf__secret" aria-label={`Key for ${row.title}`}>
                {secrets[row.id]}
              </code>
            ) : null}
          </div>
          <div className="od-thing-actions">
            {!row.taken ? (
              <Button
                type="button"
                variant="primary"
                disabled={busy}
                onClick={() => void take(row)}
              >
                Take key
              </Button>
            ) : null}
            {secrets[row.id] ? (
              <>
                <Button type="button" onClick={() => void copy(secrets[row.id])}>
                  Copy
                </Button>
                <Button type="button" onClick={() => hide(row.id)}>
                  Hide
                </Button>
              </>
            ) : row.can_show ? (
              <Button
                type="button"
                disabled={busy}
                onClick={() => void run(async () => reveal(row.id, await showKey(row.id)))}
              >
                Show key
              </Button>
            ) : null}
            {row.taken_by_me ? (
              <Button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await returnKey(row.id)
                    hide(row.id)
                  })
                }
              >
                Put back
              </Button>
            ) : null}
            {row.can_remove ? (
              <Button type="button" disabled={busy} onClick={() => void remove(row)}>
                Remove
              </Button>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  )

  const free = data?.keys.filter((row) => !row.taken) ?? []
  const taken = data?.keys.filter((row) => row.taken) ?? []

  return (
    <>
      <PageStatus
        loading={loading}
        error={error}
        errorMessage="Unable to load the spare keys."
        loadingMessage="Loading spare keys…"
        onRetry={reload}
      />
      <PageStatus inline error={failure} />
      {data ? (
        <>
          <AddKey stores={data.stores} onAdded={reload} />
          {free.length ? list(free) : <EmptyNote>No keys to spare right now.</EmptyNote>}
          {taken.length ? (
            <>
              <h2 className="od-myshelf__heading">Taken</h2>
              {list(taken)}
            </>
          ) : null}
        </>
      ) : null}
    </>
  )
}
