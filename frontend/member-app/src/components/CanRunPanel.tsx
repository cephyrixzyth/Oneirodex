import { useState, type FormEvent } from 'react'
import { Button, useResource } from '@oneirodex/ui'
import {
  fetchCanRun,
  savePcSpecs,
  type CanRun,
  type Fit,
  type FitVerdict,
  type PcSpecs,
} from '../api/pcFit'
import './CanRunPanel.css'

const PART = {
  processor: 'Processor',
  graphics: 'Graphics',
  memory: 'Memory',
  storage: 'Free space',
}
const WORD: Record<FitVerdict, string> = {
  ok: 'Good',
  close: 'Close',
  below: 'Below',
  unknown: 'Can’t tell',
}

/** The answer in one sentence, from both levels a store page gives. */
export function fitSentence({ minimum, recommended }: Pick<CanRun, 'minimum' | 'recommended'>) {
  const least = minimum?.verdict ?? recommended?.verdict
  if (least === 'below' && minimum) return 'Probably not: your PC is below the minimum.'
  if (recommended?.verdict === 'ok') return 'Yes, comfortably: your PC meets the recommendation.'
  if (minimum?.verdict === 'ok')
    return recommended?.verdict === 'close'
      ? 'Yes: well above the minimum and close to the recommendation.'
      : 'Yes, on lower settings: your PC meets the minimum.'
  if (least === 'close' || least === 'below')
    return 'Maybe: your PC is close to what the game asks for.'
  return 'Can’t tell from what is known about your PC and this game.'
}

/** "Will it run?": the member's PC against the store's requirements. */
export function CanRunPanel({ gameUuid }: { gameUuid: string }) {
  const { data, reload } = useResource(['can-run', gameUuid], ({ signal }) =>
    fetchCanRun(gameUuid, { signal }),
  )
  const [editing, setEditing] = useState(false)
  if (!data || (!data.minimum && !data.recommended)) return null
  const { specs, known } = data
  const saved = Object.values(specs).some((value) => value !== null)
  return (
    <section className="od-details-page__section od-can-run" id="will-it-run">
      <h2>Will it run?</h2>
      {editing || !saved ? (
        <SpecsForm
          specs={specs}
          onCancel={saved ? () => setEditing(false) : undefined}
          onSaved={() => {
            setEditing(false)
            reload()
          }}
        />
      ) : (
        <>
          <p>
            <strong>{fitSentence(data)}</strong>
          </p>
          {(specs.cpu && !known.cpu) || (specs.gpu && !known.gpu) ? (
            <p className="od-details-page__muted">
              Oneirodex doesn’t recognise your{' '}
              {[specs.cpu && !known.cpu && 'processor', specs.gpu && !known.gpu && 'graphics card']
                .filter(Boolean)
                .join(' or ')}
              . Write it as its maker does, such as “Ryzen 5 3600” or “RTX 3060”.
            </p>
          ) : null}
          <div className="od-can-run__levels">
            {data.minimum ? <Level name="Minimum" fit={data.minimum} /> : null}
            {data.recommended ? <Level name="Recommended" fit={data.recommended} /> : null}
          </div>
          <p className="od-details-page__muted">
            Processors and graphics cards are compared roughly. Take “Close” as worth a try.
          </p>
          <Button variant="ghost" onClick={() => setEditing(true)}>
            Change my PC
          </Button>
        </>
      )}
    </section>
  )
}

function Level({ name, fit }: { name: string; fit: Fit }) {
  return (
    <table>
      <caption>{name}</caption>
      <thead>
        <tr>
          <th scope="col">Part</th>
          <th scope="col">Asks for</th>
          <th scope="col">Yours</th>
        </tr>
      </thead>
      <tbody>
        {fit.parts.map((part) => (
          <tr key={part.part}>
            <th scope="row">{PART[part.part]}</th>
            <td>{part.needs}</td>
            <td>
              {part.have ?? 'Not set'}
              <span className={`od-can-run__verdict is-${part.verdict}`}>{WORD[part.verdict]}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const FIELDS: { key: keyof PcSpecs; label: string; hint: string; number?: boolean }[] = [
  { key: 'cpu', label: 'Processor', hint: 'Ryzen 5 3600' },
  { key: 'gpu', label: 'Graphics card', hint: 'GeForce RTX 3060' },
  { key: 'ram_gb', label: 'Memory (GB)', hint: '16', number: true },
  { key: 'free_gb', label: 'Free space (GB)', hint: '200', number: true },
]

function SpecsForm({
  specs,
  onSaved,
  onCancel,
}: {
  specs: PcSpecs
  onSaved: () => void
  onCancel?: () => void
}) {
  const [draft, setDraft] = useState({
    cpu: specs.cpu ?? '',
    gpu: specs.gpu ?? '',
    ram_gb: String(specs.ram_gb ?? ''),
    free_gb: String(specs.free_gb ?? ''),
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await savePcSpecs(draft)
      onSaved()
    } catch (err) {
      setError((err as Error)?.message || 'Couldn’t save that.')
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(event) => void save(event)}>
      <p className="od-details-page__muted">
        Say what your PC has and every game with known requirements is compared with it. In Windows
        it is under Settings › System › About. Only you see it.
      </p>
      <div className="od-can-run__fields">
        {FIELDS.map(({ key, label, hint, number }) => (
          <label key={key}>
            {label}
            <input
              type={number ? 'number' : 'text'}
              min={number ? 1 : undefined}
              step={number ? 'any' : undefined}
              maxLength={number ? undefined : 120}
              placeholder={hint}
              value={draft[key]}
              onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
            />
          </label>
        ))}
      </div>
      {error ? <p role="alert">{error}</p> : null}
      <div className="od-btn-bar">
        <Button type="submit" variant="primary" disabled={busy}>
          Save my PC
        </Button>
        {onCancel ? (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  )
}
