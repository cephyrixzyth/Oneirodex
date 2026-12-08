/** Plain-language summary of entries the rematch queue skipped, by reason. */
export type RematchSkipReasons = Partial<
  Record<'not_found' | 'not_eligible' | 'unavailable', number>
>

const LABELS: Record<keyof RematchSkipReasons, string> = {
  unavailable: 'not reachable on disk',
  not_eligible: 'already resolved',
  not_found: 'no longer listed',
}

export function addRematchSkips(total: RematchSkipReasons, next: unknown): RematchSkipReasons {
  if (!next || typeof next !== 'object') return total
  const merged: RematchSkipReasons = { ...total }
  for (const key of Object.keys(LABELS) as (keyof RematchSkipReasons)[]) {
    const value = Number((next as Record<string, unknown>)[key]) || 0
    if (value) merged[key] = (merged[key] || 0) + value
  }
  return merged
}

export function rematchSkipText(skipped: number, reasons: RematchSkipReasons = {}): string {
  if (!skipped) return ''
  const parts = (Object.keys(LABELS) as (keyof RematchSkipReasons)[])
    .filter((key) => reasons[key])
    .map((key) => `${reasons[key]} ${LABELS[key]}`)
  return parts.length ? `${skipped} skipped (${parts.join(', ')}).` : `${skipped} skipped.`
}
