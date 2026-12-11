import type { InstalledDevice } from '../pages/gameDetails/detailsTypes'

/**
 * HEROIC-LAUNCH-01: which of the member's PCs report this game installed. Each
 * companion files its own install states, so two PCs no longer merge into one.
 */
export function installedOnLabel(devices?: InstalledDevice[] | null): string | null {
  if (!devices?.length) return null
  const names = devices.map(
    (device) => device.device_name || `Device ${device.device_id.slice(-8)}`,
  )
  if (names.length === 1) return names[0]!
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

export function InstalledOnLine({ devices }: { devices?: InstalledDevice[] | null }) {
  const label = installedOnLabel(devices)
  if (!label) return null
  return (
    <p className="od-details-page__muted od-installed-on">
      <strong>Installed on</strong> {label}
    </p>
  )
}
