import { Link } from 'react-router-dom'
import type { NativePort } from '../pages/gameDetails/detailsTypes'

/**
 * RECOMP-01: a recompiled native port exists for this ROM. Names the project and
 * links its page; says whether the household's own dump is the one the port
 * accepts. Oneirodex never ships the port or any game data.
 */
const STATUS_COPY: Record<NativePort['rom_status'], (port: NativePort) => string> = {
  verified: () => 'Your ROM is the one it accepts.',
  mismatch: (port) =>
    `Your ROM is a different dump; it needs the ${port.requires || 'version the project names'}.`,
  unverified: (port) => (port.requires ? `Needs the ${port.requires}.` : 'Needs your own ROM.'),
}

export function NativePortLine({ ports }: { ports?: NativePort[] | null }) {
  if (!ports?.length) return null
  return (
    <>
      {ports.map((port) => (
        <p
          key={port.slug}
          className="od-details-page__muted od-native-port"
          data-rom-status={port.rom_status}
        >
          <strong>Native port</strong> —{' '}
          <a href={port.project_url} target="_blank" rel="noreferrer noopener">
            {port.name}
          </a>
          {port.license ? ` (${port.license})` : ''} runs this game natively on PC.{' '}
          {STATUS_COPY[port.rom_status](port)}{' '}
          <Link to="/library?play_mode=port">More native ports</Link>
        </p>
      ))}
    </>
  )
}
