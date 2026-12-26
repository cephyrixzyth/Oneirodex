import { useState, type FormEvent } from 'react'
import { Button } from '@oneirodex/ui'
import type { BackupSettings, BackupSummary } from './backupTypes'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

function hourLabel(hour: number): string {
  return new Date(2000, 0, 1, hour).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

/** When backups run, how many are kept, what they hold and where they go. */
export function BackupScheduleForm({
  summary,
  busy,
  onSave,
}: {
  summary: BackupSummary
  busy: boolean
  onSave: (changes: Partial<BackupSettings>) => Promise<boolean>
}) {
  const saved = summary.settings
  const [edits, setEdits] = useState<Partial<BackupSettings>>({})
  const draft = { ...saved, ...edits }
  const changes = Object.fromEntries(
    Object.entries(edits).filter(([key, value]) => saved[key as keyof BackupSettings] !== value),
  ) as Partial<BackupSettings>

  function edit(change: Partial<BackupSettings>) {
    setEdits((current) => ({ ...current, ...change }))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (await onSave(changes)) setEdits({})
  }

  return (
    <form onSubmit={(event) => void submit(event)}>
      <fieldset className="od-admin-fieldset" disabled={busy}>
        <legend>Automatic backups</legend>
        <div className="od-admin-field">
          <label>
            <input
              type="checkbox"
              checked={draft.auto}
              onChange={(event) => edit({ auto: event.target.checked })}
            />{' '}
            Back up automatically
          </label>
        </div>
        {draft.auto ? (
          <>
            <label className="od-admin-field">
              <span>How often</span>
              <select
                className="od-admin-input"
                value={draft.every}
                onChange={(event) => edit({ every: event.target.value as 'day' | 'week' })}
              >
                <option value="day">Every day</option>
                <option value="week">Every week</option>
              </select>
            </label>
            {draft.every === 'week' ? (
              <label className="od-admin-field">
                <span>Day</span>
                <select
                  className="od-admin-input"
                  value={draft.weekday}
                  onChange={(event) => edit({ weekday: Number(event.target.value) })}
                >
                  {DAYS.map((day, index) => (
                    <option key={day} value={index}>
                      {day}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className="od-admin-field">
              <span>Time (server time, {summary.time_zone})</span>
              <select
                className="od-admin-input"
                value={draft.hour}
                onChange={(event) => edit({ hour: Number(event.target.value) })}
              >
                {Array.from({ length: 24 }, (_, hour) => (
                  <option key={hour} value={hour}>
                    {hourLabel(hour)}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : null}
      </fieldset>
      <fieldset className="od-admin-fieldset" disabled={busy}>
        <legend>Every backup</legend>
        <label className="od-admin-field">
          <span>Backups to keep</span>
          <input
            className="od-admin-input"
            type="number"
            min={1}
            max={365}
            required
            value={draft.keep || ''}
            onChange={(event) => edit({ keep: Number(event.target.value) })}
          />
        </label>
        <div className="od-admin-field">
          <label>
            <input
              type="checkbox"
              checked={draft.include_files}
              onChange={(event) => edit({ include_files: event.target.checked })}
              aria-describedby="backup-files-help"
            />{' '}
            Include saves and uploads
          </label>
          <p id="backup-files-help" className="od-admin-hint">
            Adds game saves, guides, profile pictures, chat files and custom emoji. Backups get
            larger.
          </p>
        </div>
        <div className="od-admin-field">
          <label htmlFor="backup-folder">Folder on the server</label>
          <input
            id="backup-folder"
            className="od-admin-input"
            type="text"
            maxLength={500}
            placeholder={summary.default_folder}
            value={draft.folder}
            onChange={(event) => edit({ folder: event.target.value })}
            aria-describedby="backup-folder-help"
          />
          <p id="backup-folder-help" className="od-admin-hint">
            Leave empty for {summary.default_folder}. A folder on another disk survives a failed
            one; in Docker or Unraid, map it into the container first. Existing backups are not
            moved.
          </p>
        </div>
      </fieldset>
      <div className="od-admin-actions-row">
        <Button type="submit" variant="primary" disabled={busy || !Object.keys(changes).length}>
          Save backup settings
        </Button>
      </div>
    </form>
  )
}
