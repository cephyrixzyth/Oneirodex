import { useState, type FormEvent } from 'react'
import { Button, confirmAction } from '@oneirodex/ui'
import {
  addReceipt,
  receiptHref,
  removeHardware,
  removeReceipt,
  saveHardware,
  type Hardware,
  type HardwareFields,
} from '../../api/shelf'
import { EmptyNote } from '../../components/EmptyNote'
import { PageStatus } from '../../components/PageStatus'
import { ConditionField, ThingFields } from '../../components/ThingFields'
import { CONDITIONS, money } from '../../components/thingLabels'
import { showToast } from '../../utils/toast'

const KINDS: Record<string, string> = {
  console: 'Console',
  handheld: 'Handheld',
  controller: 'Controller',
  accessory: 'Accessory',
  pc: 'PC',
  display: 'Display',
  other: 'Other',
}
const RECEIPT_TYPES = 'application/pdf,image/jpeg,image/png,image/webp'
const MAX_RECEIPTS = 5

function summary(item: Hardware) {
  return [
    KINDS[item.kind] || item.kind,
    item.system,
    item.serial ? `serial ${item.serial}` : null,
    CONDITIONS[item.condition || ''],
    item.value_now
      ? `worth ${money(item.value_now, item.currency)}`
      : money(item.price_paid, item.currency),
    item.location ? `at ${item.location}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

function HardwareForm({
  item,
  onDone,
  onSaved,
}: {
  item: Hardware | null
  onDone: () => void
  onSaved: () => Promise<void>
}) {
  const [draft, setDraft] = useState<HardwareFields>(item ?? { kind: 'console' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const field = (key: keyof HardwareFields, value: string) =>
    setDraft((current) => ({ ...current, [key]: value || null }))

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await saveHardware(item?.id ?? null, draft)
      await onSaved()
      showToast('Hardware saved', 'success')
      onDone()
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  return (
    <form className="od-thing-form od-myshelf__card" onSubmit={(event) => void save(event)}>
      <label>
        Name
        <input
          type="text"
          value={draft.name ?? ''}
          maxLength={120}
          required
          onChange={(event) => field('name', event.target.value)}
        />
      </label>
      <label>
        Kind
        <select
          value={draft.kind || 'console'}
          onChange={(event) => field('kind', event.target.value)}
        >
          {Object.entries(KINDS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        System
        <input
          type="text"
          value={draft.system ?? ''}
          maxLength={80}
          onChange={(event) => field('system', event.target.value)}
        />
      </label>
      <label>
        Serial number
        <input
          type="text"
          value={draft.serial ?? ''}
          maxLength={80}
          onChange={(event) => field('serial', event.target.value)}
        />
      </label>
      <ConditionField draft={draft} onField={field} />
      <ThingFields draft={draft} onField={field} />
      <div className="od-thing-form__wide">
        <PageStatus inline error={error} />
        <div className="od-thing-actions">
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </Button>
          <Button type="button" disabled={busy} onClick={onDone}>
            Cancel
          </Button>
        </div>
      </div>
    </form>
  )
}

/** Consoles, controllers and other gear, each with its receipts. */
export function ShelfHardware({
  hardware,
  reload,
}: {
  hardware: Hardware[]
  reload: () => Promise<void>
}) {
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  async function change(work: () => Promise<unknown>, done: string) {
    setBusy(true)
    setError(null)
    try {
      await work()
      await reload()
      showToast(done, 'success')
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  async function remove(item: Hardware) {
    const confirmed = await confirmAction({
      title: `Remove ${item.name}?`,
      body: ['Its details and receipts go with it.'],
      confirmLabel: 'Remove',
    })
    if (confirmed) await change(() => removeHardware(item.id), 'Hardware removed')
  }

  async function dropReceipt(item: Hardware, id: number, fileName: string) {
    const confirmed = await confirmAction({
      title: 'Remove this receipt?',
      body: [fileName],
      confirmLabel: 'Remove receipt',
    })
    if (confirmed) await change(() => removeReceipt(item.id, id), 'Receipt removed')
  }

  const form = (item: Hardware | null) => (
    <HardwareForm item={item} onDone={() => setEditing(null)} onSaved={reload} />
  )

  return (
    <>
      <PageStatus inline error={error} />
      {editing === 'new' ? (
        form(null)
      ) : (
        <p>
          <Button type="button" variant="primary" onClick={() => setEditing('new')}>
            Add hardware
          </Button>
        </p>
      )}
      {hardware.length === 0 && editing !== 'new' ? (
        <EmptyNote>
          Nothing here yet. Add a console to keep its serial number and receipt.
        </EmptyNote>
      ) : null}
      <ul className="od-thing-list">
        {hardware.map((item) =>
          editing === item.id ? (
            <li key={item.id}>{form(item)}</li>
          ) : (
            <li key={item.id} className="od-thing-row">
              <div>
                <strong>{item.name}</strong>
                <span className="od-myshelf__quiet od-myshelf__line">{summary(item)}</span>
                {item.lent_to ? (
                  <span className="od-thing-row__lent">
                    Lent to {item.lent_to}
                    {item.lent_on ? ` since ${item.lent_on}` : ''}
                  </span>
                ) : null}
                {item.notes ? <span className="od-myshelf__line">{item.notes}</span> : null}
                {item.receipts.length ? (
                  <ul className="od-myshelf__receipts" aria-label={`Receipts for ${item.name}`}>
                    {item.receipts.map((receipt) => (
                      <li key={receipt.id}>
                        <a href={receiptHref(item.id, receipt.id)} target="_blank" rel="noreferrer">
                          {receipt.file_name}
                        </a>
                        <button
                          type="button"
                          className="od-cbtn"
                          disabled={busy}
                          aria-label={`Remove ${receipt.file_name}`}
                          onClick={() => void dropReceipt(item, receipt.id, receipt.file_name)}
                        >
                          ×
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
              <div className="od-thing-actions">
                {item.receipts.length < MAX_RECEIPTS ? (
                  <label className="od-cbtn od-myshelf__file">
                    Add receipt
                    <input
                      type="file"
                      accept={RECEIPT_TYPES}
                      disabled={busy}
                      aria-label={`Add a receipt for ${item.name}`}
                      onChange={(event) => {
                        const file = event.target.files?.[0]
                        event.target.value = ''
                        if (file) void change(() => addReceipt(item.id, file), 'Receipt added')
                      }}
                    />
                  </label>
                ) : null}
                <Button type="button" disabled={busy} onClick={() => setEditing(item.id)}>
                  Edit
                </Button>
                <Button type="button" disabled={busy} onClick={() => void remove(item)}>
                  Remove
                </Button>
              </div>
            </li>
          ),
        )}
      </ul>
    </>
  )
}
