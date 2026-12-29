import type { ReactNode } from 'react'
import { tServer } from './i18n.js'
import type { PreferenceChoice } from './preferencesApi.js'

export function SelectField({
  label,
  value,
  choices,
  onChange,
}: {
  label: string
  value: string
  choices: PreferenceChoice[]
  onChange: (value: string) => void
}) {
  return (
    <label className="od-preferences__field">
      <span>{label}</span>
      <select
        className="od-preferences__select"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {tServer(choice.label)}
          </option>
        ))}
      </select>
    </label>
  )
}

export function PrefsSection({
  id,
  title,
  description,
  collapsed,
  onToggle,
  children,
}: {
  id: string
  title: string
  description: string
  collapsed: boolean
  onToggle: (id: string, open: boolean) => void
  children: ReactNode
}) {
  return (
    <details
      className="od-preferences__section"
      data-prefs-section={id}
      open={!collapsed}
      onToggle={(event) => onToggle(id, event.currentTarget.open)}
    >
      <summary>
        <h3>{title}</h3>
      </summary>
      <p>{description}</p>
      {children}
    </details>
  )
}
