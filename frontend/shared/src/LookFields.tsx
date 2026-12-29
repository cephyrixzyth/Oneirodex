import { useId, type ReactNode } from 'react'
import { contrastRatio } from './look.js'
import type { PreferencesPayload, ThemeChoice } from './preferencesApi.js'
import { SelectField } from './preferencesParts.js'
import type { ThemeAutoConfig } from './themeAuto.js'
import type { RailMode } from './useRailState.js'

const FIELDS = [
  ['text_size', 'Text size'],
  ['spacing', 'Spacing'],
  ['motion', 'Motion'],
  ['menu_size', 'Side menu size'],
  ['panel_titles', 'Panel titles'],
] as const

const MENU_CHOICES: Array<{ value: RailMode; label: string }> = [
  { value: 'expanded', label: 'Icons and names' },
  { value: 'collapsed', label: 'Icons only' },
  { value: 'hidden', label: 'Hidden' },
]

/** The least contrast WCAG allows for normal text. */
const READABLE = 4.5

/** The themes this member can be shown: the chosen one, and any this device switches to. */
function themesInUse(themes: ThemeChoice[], chosen: string, auto: ThemeAutoConfig) {
  const slugs = new Set([chosen])
  if (auto.mode !== 'off') slugs.add(auto.day.slug).add(auto.night.slug)
  Object.values(auto.seasons ?? {}).forEach((theme) => slugs.add(theme.slug))
  return themes.filter((theme) => slugs.has(theme.slug))
}

export function hardToRead(accent: string, themes: ThemeChoice[]): string[] {
  if (!accent) return []
  return themes
    .filter((theme) => theme.grounds?.some((ground) => contrastRatio(accent, ground) < READABLE))
    .map((theme) => theme.name)
}

/** Accent, text size, spacing, motion, menu and panel titles, over any theme. */
export function LookFields({
  values,
  choices,
  themes,
  themeAuto,
  themeAccent,
  menu,
  onChange,
  onMenuChange,
}: {
  values: Record<string, string>
  choices: NonNullable<PreferencesPayload['choices']['look']>
  themes: ThemeChoice[]
  themeAuto: ThemeAutoConfig
  /** The theme's own accent; empty for an uploaded theme, which does not say. */
  themeAccent: string
  menu: RailMode
  onChange: (field: string, value: string) => void
  onMenuChange: (menu: RailMode) => void
}): ReactNode {
  const warningId = useId()
  const accent = values.accent || ''
  const unreadable = hardToRead(accent, themesInUse(themes, values.theme, themeAuto))
  return (
    <div className="od-preferences__theme-group">
      <h4>Your own touches</h4>
      <p>These stay when you change theme, and follow your account to your other devices.</p>
      <div className="od-preferences__accent">
        <label className="od-preferences__field">
          <span>Accent color</span>
          <input
            type="color"
            value={accent || themeAccent || '#808080'}
            aria-describedby={unreadable.length ? warningId : undefined}
            onChange={(event) => onChange('accent', event.target.value)}
          />
        </label>
        <button
          type="button"
          className="od-preferences__secondary"
          disabled={!accent}
          onClick={() => onChange('accent', '')}
        >
          Use the theme’s accent
        </button>
      </div>
      <p id={warningId} className="od-preferences__accent-note" role="status">
        {unreadable.length
          ? `This accent is hard to read on ${unreadable.join(' and ')}. Try a lighter or darker one.`
          : ''}
      </p>
      <div className="od-preferences__grid">
        {FIELDS.map(([field, label]) => (
          <SelectField
            key={field}
            label={label}
            value={values[field]}
            choices={choices[field] ?? []}
            onChange={(value) => onChange(field, value)}
          />
        ))}
        <SelectField
          label="Side menu on this device"
          value={menu}
          choices={MENU_CHOICES}
          onChange={(value) => onMenuChange(value as RailMode)}
        />
      </div>
    </div>
  )
}
