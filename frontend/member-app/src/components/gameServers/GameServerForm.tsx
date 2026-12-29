import { useState, type FormEvent } from 'react'
import { Button } from '@oneirodex/ui'
import type { GameServer, GameServerInput } from '../../api/gameServers'

const FIELDS: Array<[keyof GameServerInput, string, string]> = [
  ['display_name', 'Name', 'Valheim on the NAS'],
  ['connect_string', 'Address', 'nas.local:2456'],
  ['game_uuid', 'Game id (optional)', 'From the game page address'],
  ['health_url', 'Health URL (optional)', 'http://nas.local:8080/health'],
  ['container_id', 'Docker container, or panel: and its id (optional)', 'valheim'],
]

interface FormProps {
  initial?: GameServer | null
  /** Values for a new server, e.g. one found on the network. */
  prefill?: GameServerInput | null
  busy: boolean
  onSave: (input: GameServerInput) => void
  onCancel: () => void
}

export function GameServerForm({ initial, prefill, busy, onSave, onCancel }: FormProps) {
  const [draft, setDraft] = useState<GameServerInput>(() => ({
    display_name: initial?.display_name || prefill?.display_name || '',
    connect_string: initial?.connect_string || prefill?.connect_string || '',
    game_uuid: initial?.game_uuid || '',
    health_url: initial?.health_url || '',
    container_id: initial?.container_id || '',
    invite_note: initial?.invite_note || '',
  }))

  function submit(event: FormEvent) {
    event.preventDefault()
    onSave(draft)
  }

  return (
    <form className="od-game-servers__form" onSubmit={submit}>
      {FIELDS.map(([key, label, placeholder]) => (
        <label key={key}>
          {label}
          <input
            value={(draft[key] as string) || ''}
            placeholder={placeholder}
            required={key === 'display_name' || key === 'connect_string'}
            maxLength={key === 'display_name' ? 255 : 512}
            onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
          />
        </label>
      ))}
      <label className="od-game-servers__form-wide">
        How to join (shown to members)
        <textarea
          rows={3}
          value={draft.invite_note || ''}
          onChange={(e) => setDraft((d) => ({ ...d, invite_note: e.target.value }))}
        />
      </label>
      <div className="od-game-servers__form-actions">
        <Button type="submit" disabled={busy}>
          {initial ? 'Save server' : 'Add server'}
        </Button>
        <Button type="button" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  )
}
