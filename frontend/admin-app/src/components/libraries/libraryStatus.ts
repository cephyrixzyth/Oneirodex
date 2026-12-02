import type { LibraryRow } from './librariesModel'

const ACTIVE = new Set(['Queued', 'Running', 'Stopping'])

export type LibraryStatusTone = 'ok' | 'run' | 'warn' | 'err' | 'idle'

/** Relative time for a past ISO stamp: "just now", "5 min ago", "3 days ago". */
export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return ''
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return ''
  const minutes = Math.round((now - then) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  if (days === 1) return 'yesterday'
  if (days < 30) return `${days} days ago`
  return new Date(then).toLocaleDateString()
}

/** One status per row: running beats failed beats waiting-for-review beats fine. */
export function libraryStatus(lib: LibraryRow): { tone: LibraryStatusTone; label: string } {
  const scan = lib.last_scan
  const review = Number(lib.unmatched_count) || 0
  if (scan && ACTIVE.has(scan.status)) {
    if (scan.status === 'Queued') return { tone: 'run', label: 'Queued' }
    const pct = scan.total ? Math.min(99, Math.round((scan.done / scan.total) * 100)) : 0
    return { tone: 'run', label: pct ? `Scanning ${pct}%` : 'Scanning' }
  }
  if (scan?.status === 'Failed') return { tone: 'err', label: 'Last scan failed' }
  if (review) return { tone: 'warn', label: `${review} to review` }
  if (!scan || (!scan.at && scan.status === 'Scheduled')) {
    return lib.game_count
      ? { tone: 'ok', label: 'Up to date' }
      : { tone: 'idle', label: 'Not scanned yet' }
  }
  if (scan.status === 'Cancelled') return { tone: 'idle', label: 'Last scan cancelled' }
  return { tone: 'ok', label: 'Up to date' }
}

/** Short line for the scan drawer header. */
export function scanStatusLabel(lib: LibraryRow): string {
  const { label } = libraryStatus(lib)
  const at = timeAgo(lib.last_scan?.at)
  if (!at) return label
  return label.startsWith('Last scan') ? `${label} ${at}` : `${label} · last scan ${at}`
}

export function isScanActive(lib: LibraryRow): boolean {
  return Boolean(lib.last_scan && ACTIVE.has(lib.last_scan.status))
}
