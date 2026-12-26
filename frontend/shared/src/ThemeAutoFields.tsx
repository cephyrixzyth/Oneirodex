import type { ReactNode } from 'react'
import type { ThemeChoice } from './preferencesApi.js'
import type { ThemeAutoConfig, ThemePick } from './themeAuto.js'

interface Props {
  value: ThemeAutoConfig
  themes: ThemeChoice[]
  onChange: (next: ThemeAutoConfig) => void
}

/** Day, night and seasonal themes for this device. */
export function ThemeAutoFields({ value, themes, onChange }: Props): ReactNode {
  const change = (part: Partial<ThemeAutoConfig>) => onChange({ ...value, ...part })
  const toPick = (slug: string): ThemePick => ({
    slug,
    era: themes.find((theme) => theme.slug === slug)?.era || '',
  })
  // Fill in the rooms when the feature is first turned on, not only when a theme is changed.
  const setMode = (mode: ThemeAutoConfig['mode']) =>
    change({ mode, day: toPick(value.day.slug), night: toPick(value.night.slug) })
  const seasonal = themes.filter((theme) => theme.season)

  const themeSelect = (label: string, key: 'day' | 'night') => (
    <label className="od-preferences__field">
      <span>{label}</span>
      <select
        className="od-preferences__select"
        value={value[key].slug}
        onChange={(event) => change({ [key]: toPick(event.target.value) })}
      >
        {themes.map((theme) => (
          <option key={theme.slug} value={theme.slug}>
            {theme.name}
          </option>
        ))}
      </select>
    </label>
  )
  const timeInput = (label: string, key: 'dayStart' | 'nightStart') => (
    <label className="od-preferences__field">
      <span>{label}</span>
      <input
        className="od-preferences__select"
        type="time"
        required
        value={value[key]}
        onChange={(event) => event.target.value && change({ [key]: event.target.value })}
      />
    </label>
  )

  return (
    <div className="od-preferences__theme-group">
      <h4>Day, night and seasons</h4>
      <p>
        For this device only. While one of these applies, it is shown instead of the theme you pick
        above.
      </p>
      <div className="od-preferences__grid">
        <label className="od-preferences__field">
          <span>Switch between a day and a night theme</span>
          <select
            className="od-preferences__select"
            value={value.mode}
            onChange={(event) => setMode(event.target.value as ThemeAutoConfig['mode'])}
          >
            <option value="off">Off</option>
            <option value="device">With this device’s light or dark setting</option>
            <option value="clock">At set times</option>
          </select>
        </label>
        {value.mode !== 'off' && themeSelect('Day theme', 'day')}
        {value.mode !== 'off' && themeSelect('Night theme', 'night')}
        {value.mode === 'clock' && timeInput('Day starts', 'dayStart')}
        {value.mode === 'clock' && timeInput('Night starts', 'nightStart')}
      </div>
      {seasonal.length > 0 && (
        <label className="od-preferences__check">
          <input
            type="checkbox"
            checked={Boolean(value.seasons)}
            onChange={(event) =>
              change({
                seasons: event.target.checked
                  ? Object.fromEntries(seasonal.map((theme) => [theme.season, toPick(theme.slug)]))
                  : null,
              })
            }
          />
          Use Lantern Night in October and Winter Hearth from December 1 to January 6
        </label>
      )}
    </div>
  )
}
