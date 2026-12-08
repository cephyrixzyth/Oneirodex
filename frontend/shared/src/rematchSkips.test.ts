import { describe, expect, it } from 'vitest'
import { addRematchSkips, rematchSkipText } from './rematchSkips'

describe('rematch skip summary', () => {
  it('merges batches and names each reason', () => {
    const total = addRematchSkips(addRematchSkips({}, { unavailable: 2 }), {
      unavailable: 1,
      not_eligible: 1,
      bogus: 4,
    })
    expect(total).toEqual({ unavailable: 3, not_eligible: 1 })
    expect(rematchSkipText(4, total)).toBe(
      '4 skipped (3 not reachable on disk, 1 already resolved).',
    )
  })

  it('stays quiet when nothing was skipped and falls back without reasons', () => {
    expect(rematchSkipText(0)).toBe('')
    expect(rematchSkipText(2)).toBe('2 skipped.')
  })
})
