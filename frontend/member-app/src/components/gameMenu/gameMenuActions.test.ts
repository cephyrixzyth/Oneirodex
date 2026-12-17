import { beforeEach, describe, expect, it, vi } from 'vitest'

const sendResult = vi.fn()
const getJson = vi.fn()
vi.mock('../../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/client')>()),
  sendResult: (...args: unknown[]) => sendResult(...args),
  getJson: (...args: unknown[]) => getJson(...args),
}))

const showToast = vi.fn()
vi.mock('../../utils/toast', () => ({ showToast: (...args: unknown[]) => showToast(...args) }))

import { sendToNoctifluxRows } from './gameMenuActions'

const game = { uuid: 'g-1', name: 'Vagrant Story' }

describe('sendToNoctifluxRows', () => {
  beforeEach(() => {
    sendResult.mockReset()
    getJson.mockReset()
    showToast.mockReset()
  })

  it('lists only the recipes that are ready and sends the picked one', async () => {
    getJson.mockResolvedValue({
      ready: true,
      recipes: [
        { key: 'chd', label: 'Compress discs to CHD', files: ['a.cue', 'b.cue'], ready: true },
        { key: 'zip', label: 'Repack as zip', files: [], ready: false },
      ],
    })
    sendResult.mockResolvedValue({ ok: true, status: 201, data: { jobs: [] } })

    const rows = await sendToNoctifluxRows(game)()
    expect(getJson).toHaveBeenCalledWith('/api/admin/noctiflux/games/g-1', { label: 'Noctiflux' })
    expect(rows.map((row) => row.label)).toEqual(['Compress discs to CHD (2 files)'])

    rows[0].onSelect?.()
    await vi.waitFor(() => expect(showToast).toHaveBeenCalled())
    const [url, init] = sendResult.mock.calls[0]
    expect(url).toBe('/api/admin/noctiflux/games/g-1')
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ recipe: 'chd' })
    expect(showToast).toHaveBeenCalledWith('Compress discs to CHD: sent to Noctiflux', 'success')
  })

  it('shows nothing when Noctiflux is off', async () => {
    getJson.mockResolvedValue({ ready: false, recipes: [{ key: 'chd', ready: true }] })
    expect(await sendToNoctifluxRows(game)()).toEqual([])
  })

  it('reports the server message when sending fails', async () => {
    getJson.mockResolvedValue({
      ready: true,
      recipes: [{ key: 'chd', label: 'CHD', files: ['a.cue'], ready: true }],
    })
    sendResult.mockResolvedValue({
      ok: false,
      status: 400,
      data: { error: 'Already being processed' },
    })
    const rows = await sendToNoctifluxRows(game)()
    rows[0].onSelect?.()
    await vi.waitFor(() =>
      expect(showToast).toHaveBeenCalledWith('Already being processed', 'error'),
    )
  })
})
