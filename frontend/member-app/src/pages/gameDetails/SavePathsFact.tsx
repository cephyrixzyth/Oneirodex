import { Button, copyText, showToast } from '@oneirodex/ui'
import type { SavePath } from './detailsTypes'

const OS_LABEL: Record<string, string> = { windows: 'Windows', linux: 'Linux', mac: 'macOS' }

/** Save locations from the community manifest are local path templates. */
export function SavePathsFact({ paths }: { paths: SavePath[] }) {
  const seen = new Set<string>()
  const rows = paths.filter((p) => {
    const key = `${p.os || ''}:${p.path}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })

  async function copySavePath(path: string) {
    const copied = await copyText(path)
    showToast(
      copied ? 'Save path copied to clipboard' : 'Unable to copy save path',
      copied ? 'success' : 'error',
    )
  }
  return (
    <ul className="od-details-page__save-paths">
      {rows.map((row) => (
        <li
          key={`${row.os || 'any'}:${row.store || 'any'}:${row.path}`}
          className="od-details-page__save-path"
        >
          {row.os ? (
            <span className="od-details-page__save-os">{OS_LABEL[row.os] || row.os}</span>
          ) : null}
          {row.store ? <span className="od-details-page__save-os">{row.store}</span> : null}
          <code className="od-details-page__path-value" title={row.path}>
            {row.path}
          </code>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => void copySavePath(row.path)}
          >
            Copy save path
          </Button>
        </li>
      ))}
      <li className="od-details-page__save-note">
        From the community save-location manifest. Replace placeholders with your PC’s local paths.
      </li>
    </ul>
  )
}
