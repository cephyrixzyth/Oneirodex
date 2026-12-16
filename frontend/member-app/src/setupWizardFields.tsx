import type { ReactNode, SyntheticEvent } from 'react'

/** Step table, field builders and error parsing for the first-run setup wizard. */
export const STEP_URLS: Record<number, string> = {
  1: '/setup',
  2: '/setup/smtp',
  3: '/setup/features',
  4: '/setup/igdb',
  5: '/setup/integrations',
  6: '/setup/library',
}
export const STEP_TITLES: Record<number, string> = {
  1: 'Create your admin account',
  2: 'Email (SMTP)',
  3: 'Features',
  4: 'Connect game metadata',
  5: 'Choose API connections',
  6: 'Create your first library',
}
export const navigateWindow = (url: string) => window.location.assign(url)

export function input(
  name: string,
  label: string,
  type = 'text',
  required = false,
  value = '',
  maxLength?: number,
): ReactNode {
  return (
    <label className="auth-pilot__field" key={name}>
      <span>{label}</span>
      <input
        name={name}
        type={type}
        defaultValue={value}
        autoComplete={type === 'password' ? 'new-password' : undefined}
        maxLength={maxLength}
        required={required}
      />
    </label>
  )
}

export function checkbox(name: string, label: string, checked = true): ReactNode {
  return (
    <label className="auth-pilot__check" key={name}>
      <input name={name} type="checkbox" defaultChecked={checked} />
      <span>{label}</span>
    </label>
  )
}

/**
 * A provider key someone types or pastes ticks that provider's box. Autofill
 * fires neither event, so a browser filling a saved password into a key field
 * still never turns a service on by itself.
 */
export function tickWhenTyped(event: SyntheticEvent<HTMLFieldSetElement>, key: string): void {
  const target = event.target as HTMLInputElement | null
  if (!target || target.name !== key) return
  if ('key' in event && typeof event.key === 'string' && event.key.length !== 1) return
  const box = event.currentTarget.querySelector<HTMLInputElement>(
    `input[type="checkbox"][name="configure_${key}"]`,
  )
  if (box) box.checked = true
}

export function validationMessages(cause: unknown): string[] {
  const messageFor = (field: string, value: unknown) => {
    const message = String(value || 'Invalid value')
    if (/passwords do not match/i.test(message)) return 'Passwords must match'
    if (!field || field === 'root') return message.replace(/^Value error,\s*/i, '')
    return `${field.replaceAll('_', ' ')}: ${message}`
  }
  const detail = (cause as { data?: { detail?: unknown } })?.data?.detail
  if (Array.isArray(detail)) {
    return detail.map((item) => {
      const row = item as { loc?: unknown[]; msg?: unknown }
      const field = Array.isArray(row.loc)
        ? row.loc
            .slice(1)
            .filter((part) => part !== 'root')
            .join('.')
        : 'Setup'
      return messageFor(field, row.msg)
    })
  }
  if (detail && typeof detail === 'object') {
    return Object.entries(detail as Record<string, unknown>).flatMap(([field, messages]) =>
      (Array.isArray(messages) ? messages : [messages]).map((message) =>
        messageFor(field, message),
      ),
    )
  }
  return []
}
