import { useState } from 'react'
import { useShellConfig } from '@oneirodex/ui'
import './CompanionDownload.css'

type Platform = 'windows' | 'mac' | 'linux'
export type Flavor = 'full' | 'thin'

/** Release asset prefixes, from productName in tauri.conf.json and tauri.thin.conf.json. */
const PRODUCT: Record<Flavor, string> = { full: 'Oneirodex', thin: 'OneirodexThin' }

const FLAVORS: Array<{ flavor: Flavor; label: string; summary: string; token: string }> = [
  {
    flavor: 'full',
    label: 'Full companion',
    summary: 'Downloads, installs, updates and plays games from this library on this computer.',
    token: 'Desktop companion',
  },
  {
    flavor: 'thin',
    label: 'Thin client',
    summary:
      'Browse, social and Big Picture only. It never downloads or installs games, so it suits a shared or lounge PC.',
    token: 'Thin client',
  },
]

const INSTALLERS: Array<{
  platform: Platform
  label: string
  files: Array<{ label: string; asset: (product: string, version: string) => string }>
}> = [
  {
    platform: 'windows',
    label: 'Windows',
    files: [{ label: 'Installer (.exe)', asset: (p, v) => `${p}_${v}_x64-setup.exe` }],
  },
  // Mac files are built apart from the others and can arrive later or not at
  // all, so macOS gets the release page instead of a file that may be missing.
  { platform: 'mac', label: 'macOS', files: [] },
  {
    platform: 'linux',
    label: 'Linux',
    files: [
      { label: 'AppImage', asset: (p, v) => `${p}_${v}_amd64.AppImage` },
      { label: 'Debian package (.deb)', asset: (p, v) => `${p}_${v}_amd64.deb` },
    ],
  },
]

/** Installer URL for one flavor, platform file and version under a release base. */
export function installerUrl(
  base: string,
  flavor: Flavor,
  asset: (p: string, v: string) => string,
  version: string,
) {
  return `${base}/${asset(PRODUCT[flavor], version)}`
}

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
 * Installer links for the desktop apps that match this server's version: the
 * full companion and the thin client. Files come from the project's GitHub
 * release, so the app and server versions stay in step.
 */
export function CompanionDownload() {
  const config = useShellConfig()
  const [flavor, setFlavor] = useState<Flavor>('full')
  const sourceUrl = String(config.sourceUrl || '')
  const appVersion = String(config.appVersion || '')
  const base = companionReleaseBase(sourceUrl, appVersion)
  const version = appVersion.trim().replace(/^v/i, '')
  const current = typeof navigator === 'undefined' ? null : detectPlatform(navigator.userAgent)
  const ordered = [...INSTALLERS].sort(
    (a, b) => Number(b.platform === current) - Number(a.platform === current),
  )
  const chosen = FLAVORS.find((entry) => entry.flavor === flavor) || FLAVORS[0]
  return (
    <section className="od-companion-download" aria-labelledby="od-companion-download-heading">
      <h2 id="od-companion-download-heading">Get a desktop app</h2>
      {base ? (
        <>
          <p>
            Both apps connect to this library with a token. Version {version} matches this server.
          </p>
          <div className="od-companion-download__flavors" role="group" aria-label="Desktop app">
            {FLAVORS.map((entry) => (
              <button
                key={entry.flavor}
                type="button"
                className="od-companion-download__flavor"
                aria-pressed={flavor === entry.flavor}
                onClick={() => setFlavor(entry.flavor)}
              >
                {entry.label}
              </button>
            ))}
          </div>
          <p className="od-companion-download__summary">{chosen.summary}</p>
          <ul className="od-companion-download__list" aria-label={`${chosen.label} installers`}>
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
                    href={installerUrl(base, flavor, file.asset, version)}
                    rel="noreferrer"
                  >
                    {file.label}
                  </a>
                ))}
                {entry.files.length === 0 && (
                  <a
                    className="od-companion-download__link"
                    href={base.replace('/releases/download/', '/releases/tag/')}
                    rel="noreferrer"
                  >
                    See the release page
                  </a>
                )}
              </li>
            ))}
          </ul>
          <p className="od-companion-download__next">
            After installing, create a <strong>{chosen.token}</strong> token on this page and paste
            it into the app&apos;s Connect screen.
          </p>
        </>
      ) : (
        <p>
          Desktop companion and thin client installers are published with each Oneirodex release.
          Ask your server admin where to get the version that matches this server.
        </p>
      )}
    </section>
  )
}
