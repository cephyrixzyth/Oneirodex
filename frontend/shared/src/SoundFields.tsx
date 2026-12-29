import { useSyncExternalStore, type ReactNode } from 'react'
import {
  onSoundSettings,
  setSoundSettings,
  soundSample,
  soundSettings,
  type SoundSettings,
} from './deviceSound.js'

const SETS: Record<SoundSettings['menu'], string> = {
  off: 'Off',
  theme: 'What fits the theme',
  soft: 'Soft',
  glass: 'Glass',
  arcade: 'Arcade',
  wood: 'Wood',
}

/** Sound settings of this device. Nothing shows in an app that makes no sounds. */
export function SoundFields(): ReactNode {
  const settings = useSyncExternalStore(onSoundSettings, soundSettings)
  if (!soundSample()) return null
  const on = settings.menu !== 'off' || settings.gameMusic || settings.speak
  return (
    <>
      <label className="od-preferences__field">
        <span>Menu sounds on this device</span>
        <select
          className="od-preferences__select"
          value={settings.menu}
          onChange={(event) => {
            setSoundSettings({ menu: event.target.value as SoundSettings['menu'] })
            soundSample()?.()
          }}
        >
          {Object.entries(SETS).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="od-preferences__check">
        <input
          type="checkbox"
          checked={settings.gameMusic}
          onChange={(event) => setSoundSettings({ gameMusic: event.target.checked })}
        />
        Play a game&rsquo;s own soundtrack softly on its page and in Big Picture
      </label>
      {'speechSynthesis' in window ? (
        <label className="od-preferences__check">
          <input
            type="checkbox"
            checked={settings.speak}
            onChange={(event) => setSoundSettings({ speak: event.target.checked })}
          />
          Say the names of games and menus aloud in Big Picture
        </label>
      ) : null}
      {on ? (
        <label className="od-preferences__field">
          <span>How loud</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={settings.volume}
            onChange={(event) => setSoundSettings({ volume: Number(event.target.value) })}
            onPointerUp={() => soundSample()?.()}
          />
        </label>
      ) : null}
    </>
  )
}
