// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import {
  bindPairingPanel,
  claimDevicePairing,
  pairingQrSvg,
  startDevicePairing,
} from './pairing'

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const START = {
  ok: true,
  pairing_id: 'p1',
  code: 'ABCD-2345',
  poll_secret: 'secret',
  expires_in: 600,
  approve_path: '/pair?code=ABCD2345',
}

describe('pairing api', () => {
  it('starts and claims without cookies or redirects', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(START))
      .mockResolvedValueOnce(jsonResponse({ ok: true, status: 'paired', token: 'gt_ab_cd' }))
    const start = await startDevicePairing('https://od.test', 'Deck', 'companion', fetchImpl)
    expect(start.code).toBe('ABCD-2345')
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://od.test/api/pairing/start')
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit' })
    expect(JSON.parse(init.body)).toEqual({ device_name: 'Deck', preset: 'companion' })
    const claim = await claimDevicePairing('https://od.test', start, fetchImpl)
    expect(claim).toEqual({ status: 'paired', token: 'gt_ab_cd', user_name: null })
  })

  it('explains an older server', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    await expect(startDevicePairing('https://od.test', 'Deck', 'companion', fetchImpl)).rejects.toThrow(
      /does not support pairing/,
    )
  })

  it('surfaces server errors', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(jsonResponse({ ok: false, error: { message: 'Too many devices' } }, 429))
    await expect(startDevicePairing('https://od.test', 'Deck', 'companion', fetchImpl)).rejects.toThrow(
      'Too many devices',
    )
  })

  it('draws a QR svg', () => {
    expect(pairingQrSvg('https://od.test/pair?code=ABCD2345')).toMatch(/^<svg/)
  })
})

describe('pairing panel', () => {
  function mount() {
    const root = document.createElement('div')
    root.innerHTML = `
      <button id="pair-btn"></button>
      <div id="pair-panel" hidden>
        <p id="pair-code"></p><div id="pair-qr"></div><p id="pair-link"></p>
        <p id="pair-status"></p><button id="pair-cancel"></button>
      </div>`
    return root
  }

  it('shows the code and QR, then hands the token over once approved', async () => {
    vi.useFakeTimers()
    const root = mount()
    const onPaired = vi.fn()
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(START))
      .mockResolvedValueOnce(jsonResponse({ ok: true, status: 'pending' }))
      .mockResolvedValueOnce(jsonResponse({ ok: true, status: 'paired', token: 'gt_x_y' }))
    bindPairingPanel(root, {
      baseUrl: () => 'https://od.test',
      deviceName: () => 'Deck',
      onPaired,
      fetchImpl,
      intervalMs: 10,
    })
    root.querySelector<HTMLButtonElement>('#pair-btn')!.click()
    await vi.waitFor(() => expect(root.querySelector('#pair-code')!.textContent).toBe('ABCD-2345'))
    expect(root.querySelector('#pair-qr')!.innerHTML).toMatch(/<svg/)
    expect(root.querySelector('#pair-link')!.textContent).toBe(
      'https://od.test/pair?code=ABCD2345',
    )
    await vi.advanceTimersByTimeAsync(10)
    await vi.advanceTimersByTimeAsync(10)
    await vi.waitFor(() => expect(onPaired).toHaveBeenCalledWith('https://od.test', 'gt_x_y'))
    expect(root.querySelector<HTMLElement>('#pair-panel')!.hidden).toBe(true)
    vi.useRealTimers()
  })

  it('asks for the server URL first', () => {
    const root = mount()
    const fetchImpl = vi.fn()
    bindPairingPanel(root, { baseUrl: () => '', deviceName: () => 'x', onPaired: vi.fn(), fetchImpl })
    root.querySelector<HTMLButtonElement>('#pair-btn')!.click()
    expect(root.querySelector('#pair-status')!.textContent).toMatch(/server URL/)
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})
