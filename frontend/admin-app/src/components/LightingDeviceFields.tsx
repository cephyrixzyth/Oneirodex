import type { LightingDraft } from './AmbientLightingPanel'

type Props = {
  draft: LightingDraft
  setDraft: (next: LightingDraft) => void
}

/** WLED and OpenRGB settings for the ambient-lighting card (INSP-15). */
export function LightingDeviceFields({ draft, setDraft }: Props) {
  const text = (key: keyof LightingDraft, label: string, extra: Record<string, unknown> = {}) => (
    <label className="od-admin-field">
      {label}
      <input
        className="od-admin-input"
        value={String(draft[key] ?? '')}
        onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
        {...extra}
      />
    </label>
  )
  if (draft.provider === 'wled') {
    return (
      <>
        {text('wled_url', 'WLED URL', {
          type: 'url',
          required: true,
          maxLength: 2048,
          placeholder: 'http://192.168.1.30',
        })}
        {text('wled_play_preset', 'Preset while playing (optional)', {
          inputMode: 'numeric',
          placeholder: 'Uses the accent color when blank',
        })}
        {text('wled_stop_preset', 'Preset when play stops (optional)', {
          inputMode: 'numeric',
          placeholder: 'Turns the strip off when blank',
        })}
      </>
    )
  }
  return (
    <>
      <p className="od-admin-hint">
        Turn on the SDK server in OpenRGB and save two profiles there, for example Playing and Idle.
        Oneirodex loads them by name.
      </p>
      {text('openrgb_host', 'OpenRGB address', {
        required: true,
        maxLength: 255,
        placeholder: '192.168.1.40:6742',
      })}
      {text('openrgb_play_profile', 'Profile while playing', { required: true, maxLength: 200 })}
      {text('openrgb_stop_profile', 'Profile when play stops (optional)', { maxLength: 200 })}
    </>
  )
}
