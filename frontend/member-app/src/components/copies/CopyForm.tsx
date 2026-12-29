import { useState, type FormEvent, type InputHTMLAttributes } from 'react'
import { Button } from '@oneirodex/ui'
import {
  addCopy,
  updateCopy,
  type CopyFields,
  type GameCopy,
  type OwnField,
} from '../../api/copies'
import { showToast } from '../../utils/toast'
import { PageStatus } from '../PageStatus'
import { ConditionField, OptionSelect, ThingFields } from '../ThingFields'
import { COMPLETENESS, CONDITIONS } from '../thingLabels'

const MAX_OWN_FIELDS = 20

function OwnFields({
  fields,
  onChange,
}: {
  fields: OwnField[]
  onChange: (fields: OwnField[]) => void
}) {
  const set = (index: number, part: Partial<OwnField>) =>
    onChange(fields.map((field, at) => (at === index ? { ...field, ...part } : field)))
  return (
    <div className="od-thing-form__wide od-copy-own">
      {fields.map((field, index) => (
        <div key={index} className="od-copy-own__row">
          <input
            type="text"
            aria-label={`Name of your field ${index + 1}`}
            placeholder="Name"
            maxLength={40}
            value={field.name}
            onChange={(event) => set(index, { name: event.target.value })}
          />
          <input
            type="text"
            aria-label={`${field.name || `Your field ${index + 1}`}: value`}
            placeholder="Value"
            maxLength={200}
            value={field.value}
            onChange={(event) => set(index, { value: event.target.value })}
          />
          <Button
            type="button"
            size="sm"
            onClick={() => onChange(fields.filter((_field, at) => at !== index))}
          >
            Remove
          </Button>
        </div>
      ))}
      {fields.length < MAX_OWN_FIELDS ? (
        <Button
          type="button"
          size="sm"
          onClick={() => onChange([...fields, { name: '', value: '' }])}
        >
          Add a field of your own
        </Button>
      ) : null}
    </div>
  )
}

/** Adds a copy, or changes one. Without a game it asks for the name and system. */
export function CopyForm({
  copy,
  initial,
  onSaved,
  onClose,
}: {
  copy?: GameCopy
  initial?: CopyFields
  onSaved: (copy: GameCopy) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState<CopyFields>(copy ?? { kind: 'physical', ...initial })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  function field<K extends keyof CopyFields>(key: K, value: CopyFields[K]) {
    setDraft((current) => ({ ...current, [key]: value === '' ? null : value }))
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onSaved(copy ? await updateCopy(copy.id, draft) : await addCopy(draft))
      showToast('Copy saved', 'success')
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  const text = (
    key: keyof CopyFields,
    label: string,
    extra: InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <label>
      {label}
      <input
        type="text"
        {...extra}
        value={(draft[key] as string | null | undefined) ?? ''}
        onChange={(event) => field(key, event.target.value)}
      />
    </label>
  )
  const grade = (key: 'grade_game' | 'grade_box' | 'grade_manual', label: string) => (
    <OptionSelect
      label={label}
      value={draft[key] ?? ''}
      options={CONDITIONS}
      onChange={(value) => field(key, value)}
    />
  )

  return (
    <form className="od-thing-form" onSubmit={(event) => void save(event)}>
      {draft.game_uuid ? null : (
        <>
          {text('title', 'Game', { maxLength: 255, required: true })}
          {text('system', 'System', { maxLength: 80, placeholder: 'Nintendo Switch' })}
        </>
      )}
      <label>
        Kind
        <select
          value={draft.kind || 'physical'}
          onChange={(event) => field('kind', event.target.value as 'physical')}
        >
          <option value="physical">Physical</option>
          <option value="digital">Digital</option>
        </select>
      </label>
      {text('edition', 'Edition', { maxLength: 120 })}
      {text('region', 'Region', { maxLength: 32 })}
      <ConditionField draft={draft} onField={field} />
      <OptionSelect
        label="In the box"
        value={draft.completeness ?? ''}
        options={COMPLETENESS}
        onChange={(value) => field('completeness', value)}
      />
      <ThingFields draft={draft} onField={field} />
      <label className="od-copy-check od-thing-form__wide">
        <input
          type="checkbox"
          checked={Boolean(draft.swap)}
          onChange={(event) => field('swap', event.target.checked)}
        />
        On the swap list: others here see the game, its condition and its photos
      </label>
      {draft.swap
        ? text('swap_note', 'What you would like for it', {
            maxLength: 200,
            placeholder: 'A racing game',
          })
        : null}
      <details
        className="od-thing-form__wide od-copy-more"
        open={
          Boolean(
            draft.grade_game ||
            draft.grade_box ||
            draft.grade_manual ||
            draft.graded_by ||
            draft.barcode ||
            draft.own_fields?.length,
          ) || undefined
        }
      >
        <summary>Grades, barcode and your own fields</summary>
        <div className="od-thing-form">
          {grade('grade_game', 'Game or disc')}
          {grade('grade_box', 'Box')}
          {grade('grade_manual', 'Manual')}
          {text('graded_by', 'Graded by', { maxLength: 40, placeholder: 'WATA, VGA, CGC' })}
          {text('grade', 'Grade', { maxLength: 20, placeholder: '9.4 A+' })}
          {text('cert_number', 'Certificate number', { maxLength: 40 })}
          {text('barcode', 'Barcode', { maxLength: 20, inputMode: 'numeric' })}
          <OwnFields
            fields={draft.own_fields ?? []}
            onChange={(fields) => field('own_fields', fields)}
          />
        </div>
      </details>
      <PageStatus inline error={error} />
      <div className="od-thing-actions od-thing-form__wide">
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save copy'}
        </Button>
        <Button type="button" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
