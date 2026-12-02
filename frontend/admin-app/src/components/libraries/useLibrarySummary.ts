import { useEffect, useState } from 'react'
import { getJson } from '../../api/adminApi'
import type { LibraryRow } from './librariesModel'

const ACTIVE = new Set(['Queued', 'Running', 'Stopping'])

/**
 * Counts for the Library tab badges: folders waiting for review and scans
 * queued or running. Loaded once when the Library page is entered; a failed
 * load just hides the badges.
 */
export function useLibrarySummary(enabled: boolean) {
  const [summary, setSummary] = useState({ review: 0, active: 0 })
  useEffect(() => {
    if (!enabled) return undefined
    let cancelled = false
    getJson('/api/get_libraries')
      .then((rows) => {
        if (cancelled || !Array.isArray(rows)) return
        let review = 0
        let active = 0
        for (const lib of rows as LibraryRow[]) {
          review += Number(lib.unmatched_count) || 0
          if (lib.last_scan && ACTIVE.has(lib.last_scan.status)) active += 1
        }
        setSummary({ review, active })
      })
      .catch(() => {
        /* badges are optional */
      })
    return () => {
      cancelled = true
    }
  }, [enabled])
  return summary
}
