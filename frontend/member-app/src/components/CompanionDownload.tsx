import { useShellConfig } from '@oneirodex/ui'
import './CompanionDownload.css'

type Platform = 'windows' | 'mac' | 'linux'

const INSTALLERS: Array<{
  platform: Platform
  label: string
  files: Array<{ label: string; asset: (version: string) => string }>
}> = [
  {
    platform: 'windows',
    label: 'Windows',
    files: [{ label: 'Installer (.exe)', asset: (v) => `Oneirodex_${v}_x64-setup.exe` }],
  },
  {
    platform: 'mac',
    label: 'macOS',
    files: [{ label: 'Disk image (.dmg)', asset: (v) => `Oneirodex_${v}_universal.dmg` }],
  },
  {
    platform: 'linux',
    label: 'Linux',
    files: [
      { label: 'AppImage', asset: (v) => `Oneirodex_${v}_amd64.AppImage` },
      { label: 'Debian package (.deb)', asset: (v) => `Oneirodex_${v}_amd64.deb` },
    ],
  },
]

export function detectPlatform(userAgent: string): Platform | null {
  const agent = String(userAgent || '').toLowerCase()
  if (agent.includes('windows')) return 'windows'
  if (agent.includes('mac os') || agent.includes('macintosh')) return 'mac'
  if (agent.includes('linux') && !agent.includes('android')) return 'linux'
  return null
}

/** The release page for this server's version, when the source is a GitHub repository. */
export function companionReleaseBase(sourceUrl: string, appVersion: string): string | null {
  const version = appVersion.trim().replace(/^v/i, '')
  if (!/^\d+\.\d+\.\d+$/.test(version)) return null
  let url: URL
  try {
    url = new URL(sourceUrl)
  } catch {
    return null
  }
  const parts = url.pathname.split('/').filter(Boolean)
  if (url.protocol !== 'https:' || url.hostname !== 'github.com' || parts.length < 2) return null
  return `https://github.com/${parts[0]}/${parts[1].replace(/\.git$/, '')}/releases/download/v${version}`
}

/**
 * Installer links for the desktop companion that matches this server's
 * version. Files come from the project's GitHub release, so the companion and
 * server versions stay in step.
 */
export function CompanionDownload() {
  const config = useShellConfig()
  const sourceUrl = String(config.sourceUrl || '')
  const appVersion = String(config.appVersion || '')
  const base = companionReleaseBase(sourceUrl, appVersion)
  const version = appVersion.trim().replace(/^v/i, '')
  const current = typeof navigator === 'undefined' ? null : detectPlatform(navigator.userAgent)
  const ordered = [...INSTALLERS].sort(
    (a, b) => Number(b.platform === current) - Number(a.platform === current),
  )
  return (
    <section className="od-companion-download" aria-labelledby="od-companion-download-heading">
      <h2 id="od-companion-download-heading">Get the desktop companion</h2>
      {base ? (
        <>
          <p>
            Install the companion on your computer to download, install, update and play games from
            this library. Version {version} matches this server.
          </p>
          <ul className="od-companion-download__list">
            {ordered.map((entry) => (
              <li key={entry.platform} className="od-companion-download__platform">
                <strong>
                  {entry.label}
                  {entry.platform === current ? ' (this device)' : ''}
                </strong>
                {entry.files.map((file) => (
                  <a
                    key={file.label}
                    className="od-companion-download__link"
                    href={`${base}/${file.asset(version)}`}
                    rel="noreferrer"
                  >
                    {file.label}
                  </a>
                ))}
              </li>
            ))}
          </ul>
          <p className="od-companion-download__next">
            After installing, create a <strong>Desktop companion</strong> token below and paste it
            into the companion&apos;s Connect screen.
          </p>
        </>
      ) : (
        <p>
          Companion installers are published with each Oneirodex release. Ask your server admin
          where to get the version that matches this server.
        </p>
      )}
    </section>
  )
}
