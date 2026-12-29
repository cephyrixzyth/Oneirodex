import { useState, type FormEvent } from 'react'
import { Button } from '@oneirodex/ui'
import { deviceTimezone, saveNight, type GameNight } from '../../api/household'
import { PageStatus } from '../../components/PageStatus'
import { PeoplePicker } from './PeoplePicker'

const REMINDERS: [number, string][] = [
  [0, 'No reminder'],
  [60, '1 hour before'],
  [180, '3 hours before'],
  [1440, 'The day before'],
]

/** What a date field takes: the time on this device, without its zone. */
export function localInput(when: Date) {
  const shifted = new Date(when.getTime() - when.getTimezoneOffset() * 60000)
  return shifted.toISOString().slice(0, 16)
}

function nextEvening() {
  const when = new Date()
  when.setDate(when.getDate() + 1)
  when.setHours(19, 0, 0, 0)
  return when
}

export function NightForm({
  night = null,
  games = [],
  people = [],
  onSaved,
  onCancel,
}: {
  night?: GameNight | null
  games?: string[]
  people?: number[]
  onSaved: (night: GameNight) => void
  onCancel: () => void
}) {
  const guests = night ? night.guests : []
  const [draft, setDraft] = useState({
    title: night?.title ?? '',
    when: localInput(night ? new Date(night.starts_at) : nextEvening()),
    location: night?.location ?? '',
    notes: night?.notes ?? '',
    remind: night?.remind_minutes ?? 60,
  })
  const [asked, setAsked] = useState<number[]>(night ? guests.map((guest) => guest.id) : people)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const set = (change: Partial<typeof draft>) => setDraft({ ...draft, ...change })

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onSaved(
        await saveNight(night?.id ?? null, {
          title: draft.title,
          starts_at: new Date(draft.when).toISOString(),
          timezone: deviceTimezone(),
          location: draft.location,
          notes: draft.notes,
          remind_minutes: draft.remind,
          guest_ids: asked,
          ...(night ? {} : { game_uuids: games }),
        }),
      )
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  return (
    <form className="od-thing-form od-household__card" onSubmit={(event) => void save(event)}>
      <label>
        Name
        <input
          type="text"
          maxLength={120}
          placeholder="Game night"
          value={draft.title}
          onChange={(event) => set({ title: event.target.value })}
        />
      </label>
      <label>
        When
        <input
          type="datetime-local"
          required
          value={draft.when}
          onChange={(event) => set({ when: event.target.value })}
        />
      </label>
      <label>
        Where
        <input
          type="text"
          maxLength={120}
          placeholder="Living room, or a voice channel"
          value={draft.location}
          onChange={(event) => set({ location: event.target.value })}
        />
      </label>
      <label>
        Reminder
        <select
          value={draft.remind}
          onChange={(event) => set({ remind: Number(event.target.value) })}
        >
          {REMINDERS.map(([minutes, label]) => (
            <option key={minutes} value={minutes}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="od-thing-form__wide">
        Notes
        <textarea
          rows={2}
          maxLength={1000}
          placeholder="Bring a controller"
          value={draft.notes}
          onChange={(event) => set({ notes: event.target.value })}
        />
      </label>
      <PeoplePicker
        legend="Who is invited"
        value={asked}
        onChange={setAsked}
        already={night?.hosting ? guests.filter((guest) => guest.name !== night.host) : guests}
      />
      <div className="od-thing-form__wide od-thing-actions">
        <PageStatus inline error={error} />
        <Button type="submit" variant="primary" disabled={busy}>
          {night ? 'Save changes' : 'Send invitations'}
        </Button>
        <Button type="button" onClick={onCancel}>
          Close
        </Button>
      </div>
    </form>
  )
}
