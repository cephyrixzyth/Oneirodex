import { useState } from 'react'
import { Button, confirmAction } from '@oneirodex/ui'
import {
  addPhoto,
  photoHref,
  removeCopy,
  removePhoto,
  type CopyFields,
  type GameCopy,
} from '../../api/copies'
import { showToast } from '../../utils/toast'
import { PageStatus } from '../PageStatus'
import { copyParts, money } from '../thingLabels'
import { CopyForm } from './CopyForm'
import { ValueLine } from './ValueLine'
import './copies.css'

const MAX_PHOTOS = 8
const PHOTO_TYPES = 'image/jpeg,image/png,image/webp'

function summary(copy: GameCopy) {
  return [
    ...copyParts(copy),
    copy.value_now
      ? `worth ${money(copy.value_now, copy.currency)}`
      : money(copy.price_paid, copy.currency),
    copy.location ? `at ${copy.location}` : null,
    copy.swap ? 'on the swap list' : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Where to look up what a boxed game sells for. Nothing is sent until one is opened. */
function priceLinks(name: string, system: string | null | undefined, copy: GameCopy) {
  const plain = (system || '').replace(/\s*\(.*\)$/, '')
  const words = [name, plain, copy.edition].filter(Boolean).join(' ')
  const guide = new URLSearchParams({ q: copy.barcode || words, type: 'prices' })
  const sold = new URLSearchParams({ _nkw: words, LH_Sold: '1', LH_Complete: '1' })
  return [
    { label: 'Price guide', href: `https://www.pricecharting.com/search-products?${guide}` },
    { label: 'Sold on eBay', href: `https://www.ebay.com/sch/i.html?${sold}` },
  ]
}

function Photos({ copy, onChange }: { copy: GameCopy; onChange: (photos: number[]) => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const photos = copy.photos ?? []

  async function run(work: () => Promise<number[]>) {
    setBusy(true)
    setError(null)
    try {
      onChange(await work())
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  async function add(files: FileList | null) {
    // One at a time, so the ones that were kept stay when a later one is refused.
    let kept = photos
    for (const file of Array.from(files ?? [])) {
      const before = kept
      await run(async () => (kept = [...before, await addPhoto(copy.id, file)]))
    }
  }

  async function remove(photo: number) {
    if (!(await confirmAction({ title: 'Remove this photo?', confirmLabel: 'Remove photo' })))
      return
    await run(async () => {
      await removePhoto(copy.id, photo)
      return photos.filter((id) => id !== photo)
    })
  }

  return (
    <>
      <ul className="od-copy-photos">
        {photos.map((photo, index) => (
          <li key={photo}>
            <a href={photoHref(copy.id, photo)} target="_blank" rel="noreferrer">
              <img src={photoHref(copy.id, photo)} alt={`Photo ${index + 1}`} loading="lazy" />
            </a>
            <Button
              type="button"
              size="sm"
              disabled={busy}
              aria-label={`Remove photo ${index + 1}`}
              onClick={() => void remove(photo)}
            >
              Remove
            </Button>
          </li>
        ))}
        {photos.length < MAX_PHOTOS ? (
          <li>
            <label className="od-cbtn od-copy-file">
              {busy ? 'Working…' : 'Add photos'}
              <input
                type="file"
                accept={PHOTO_TYPES}
                multiple
                disabled={busy}
                onChange={(event) => {
                  void add(event.target.files)
                  event.target.value = ''
                }}
              />
            </label>
          </li>
        ) : null}
      </ul>
      <PageStatus inline error={error} />
    </>
  )
}

function CopyRow({
  copy,
  name,
  system,
  busy,
  onEdit,
  onRemove,
  onPhotos,
}: {
  copy: GameCopy
  name: string
  system?: string | null
  busy: boolean
  onEdit: () => void
  onRemove: () => void
  onPhotos: (photos: number[]) => void
}) {
  const [open, setOpen] = useState(false)
  const count = copy.photos?.length ?? 0
  return (
    <li className="od-thing-row">
      <div className="od-copy-row__words">
        {copy.game_uuid ? null : (
          <span className="od-copy-row__name">{[name, system].filter(Boolean).join(', ')}</span>
        )}
        <strong>{summary(copy)}</strong>
        {copy.lent_to ? (
          <span className="od-thing-row__lent">
            Lent to {copy.lent_to}
            {copy.lent_on ? ` since ${copy.lent_on}` : ''}
          </span>
        ) : null}
        {copy.own_fields?.map((field) => (
          <span key={field.name} className="od-thing-row__lent">
            {field.name}: {field.value}
          </span>
        ))}
        {copy.notes ? <p className="od-details-page__muted">{copy.notes}</p> : null}
      </div>
      <div className="od-thing-actions">
        <Button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {count ? `Photos (${count}) and value` : 'Photos and value'}
        </Button>
        <Button type="button" disabled={busy} onClick={onEdit}>
          Edit
        </Button>
        <Button type="button" disabled={busy} onClick={onRemove}>
          Remove
        </Button>
      </div>
      {open ? (
        <div className="od-copy-row__more">
          <Photos copy={copy} onChange={onPhotos} />
          {copy.kind === 'digital' ? null : (
            <p className="od-copy-links">
              Look up what it sells for:{' '}
              {priceLinks(name, system, copy).map((link) => (
                <a key={link.label} href={link.href} target="_blank" rel="noreferrer">
                  {link.label}
                </a>
              ))}
            </p>
          )}
          <ValueLine
            points={(copy.values ?? []).filter((point) => point.currency === copy.currency)}
            currency={copy.currency}
          />
          {(copy.values?.length ?? 0) < 2 ? (
            <p className="od-details-page__muted">
              Change <em>Worth today</em> now and then, and a line shows how it went.
            </p>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}

/** Copies with everything that can be done to one. */
export function CopyList({
  copies,
  onChange,
  initial,
  nameOf,
  systemOf,
  empty,
}: {
  copies: GameCopy[]
  onChange: (copies: GameCopy[]) => void
  /** What a new copy starts with: the game it is of. */
  initial?: CopyFields
  nameOf: (copy: GameCopy) => string
  systemOf?: (copy: GameCopy) => string | null | undefined
  empty?: string
}) {
  const [editing, setEditing] = useState<GameCopy | 'new' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  const put = (row: GameCopy) =>
    onChange(
      copies.some((copy) => copy.id === row.id)
        ? copies.map((copy) => (copy.id === row.id ? { ...copy, ...row } : copy))
        : [...copies, row],
    )

  async function remove(copy: GameCopy) {
    const confirmed = await confirmAction({
      title: 'Remove this copy record?',
      body: [summary(copy), 'Its notes, photos, price and lending details go with it.'],
      confirmLabel: 'Remove copy',
    })
    if (!confirmed) return
    setBusy(true)
    setError(null)
    try {
      await removeCopy(copy.id)
      onChange(copies.filter((item) => item.id !== copy.id))
      // The form may be open on the copy that just went away.
      setEditing((current) => (current === copy ? null : current))
      showToast('Copy removed', 'success')
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageStatus inline error={error} />
      {copies.length ? (
        <ul className="od-thing-list">
          {copies.map((copy) => (
            <CopyRow
              key={copy.id}
              copy={copy}
              name={nameOf(copy)}
              system={systemOf ? systemOf(copy) : copy.system}
              busy={busy}
              onEdit={() => setEditing(copy)}
              onRemove={() => void remove(copy)}
              onPhotos={(photos) => put({ ...copy, photos })}
            />
          ))}
        </ul>
      ) : empty ? (
        <p className="od-details-page__muted">{empty}</p>
      ) : null}
      {editing === null ? (
        <Button type="button" onClick={() => setEditing('new')}>
          Add a copy
        </Button>
      ) : (
        <CopyForm
          key={editing === 'new' ? 'new' : editing.id}
          copy={editing === 'new' ? undefined : editing}
          initial={initial}
          onSaved={(row) => {
            put(row)
            setEditing(null)
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  )
}
