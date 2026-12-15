/**
 * Pair this companion with a short code instead of pasting a token (INSP-12).
 *
 * The companion asks the server for a pairing code, shows it with a QR of the
 * approve link, and polls until a signed-in member approves it on the Pair a
 * device page. The server then hands over an API token exactly once.
 */
import qrcode from 'qrcode-generator'

export interface PairingStart {
  pairing_id: string
  code: string
  poll_secret: string
  expires_in: number
  approve_path: string
}

export type ClaimResult =
  | { status: 'pending' }
  | { status: 'expired' }
  | { status: 'paired'; token: string; user_name?: string | null }

type JsonRecord = Record<string, unknown>

function errorText(data: JsonRecord | null, status: number): string {
  const error = data?.error
  if (error && typeof error === 'object' && typeof (error as JsonRecord).message === 'string') {
    return (error as JsonRecord).message as string
  }
  if (typeof data?.message === 'string') return data.message
  if (typeof error === 'string') return error
  return `Server answered ${status}`
}

async function postJson(
  fetchImpl: typeof fetch,
  url: string,
  body: unknown,
): Promise<JsonRecord | null> {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    redirect: 'error',
    credentials: 'omit',
  })
  let data: JsonRecord | null = null
  try {
    const parsed: unknown = await response.json()
    data = parsed && typeof parsed === 'object' ? (parsed as JsonRecord) : null
  } catch {
    data = null
  }
  if (!response.ok) throw new Error(errorText(data, response.status))
  return data
}

export async function startDevicePairing(
  baseUrl: string,
  deviceName: string,
  preset: 'companion' | 'thin' = 'companion',
  fetchImpl: typeof fetch = fetch,
): Promise<PairingStart> {
  const data = await postJson(fetchImpl, `${baseUrl}/api/pairing/start`, {
    device_name: deviceName,
    preset,
  })
  if (!data || typeof data.code !== 'string' || typeof data.poll_secret !== 'string') {
    throw new Error('This server does not support pairing codes yet. Use an API token instead.')
  }
  return data as unknown as PairingStart
}

export async function claimDevicePairing(
  baseUrl: string,
  start: Pick<PairingStart, 'pairing_id' | 'poll_secret'>,
  fetchImpl: typeof fetch = fetch,
): Promise<ClaimResult> {
  const data = await postJson(fetchImpl, `${baseUrl}/api/pairing/claim`, {
    pairing_id: start.pairing_id,
    poll_secret: start.poll_secret,
  })
  if (data?.status === 'paired' && typeof data.token === 'string') {
    const userName = typeof data.user_name === 'string' ? data.user_name : null
    return { status: 'paired', token: data.token, user_name: userName }
  }
  return { status: data?.status === 'expired' ? 'expired' : 'pending' }
}

/** SVG markup for a QR code of `text` (pure data; no user markup goes in). */
export function pairingQrSvg(text: string): string {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true })
}

export function approveUrl(baseUrl: string, start: PairingStart): string {
  return `${baseUrl}${start.approve_path}`
}

export interface PairingPanelOptions {
  baseUrl: () => string
  deviceName: () => string
  onPaired: (baseUrl: string, token: string) => void
  fetchImpl?: typeof fetch
  intervalMs?: number
  now?: () => number
}

/**
 * Wire the Pair with a code button. Returns a cancel function for tests.
 */
export function bindPairingPanel(root: HTMLElement, options: PairingPanelOptions): () => void {
  const button = root.querySelector<HTMLButtonElement>('#pair-btn')
  const panel = root.querySelector<HTMLElement>('#pair-panel')
  const codeEl = root.querySelector<HTMLElement>('#pair-code')
  const qrEl = root.querySelector<HTMLElement>('#pair-qr')
  const linkEl = root.querySelector<HTMLElement>('#pair-link')
  const statusEl = root.querySelector<HTMLElement>('#pair-status')
  const cancelBtn = root.querySelector<HTMLButtonElement>('#pair-cancel')
  if (!button || !panel || !codeEl || !qrEl || !statusEl || !linkEl) return () => {}
  const fetchImpl = options.fetchImpl ?? fetch
  const interval = options.intervalMs ?? 2000
  const now = options.now ?? Date.now
  let timer: ReturnType<typeof setTimeout> | null = null
  let generation = 0

  const setStatus = (text: string, tone: 'info' | 'error' | 'success' = 'info') => {
    statusEl.textContent = text
    statusEl.dataset.tone = tone
  }

  const stop = () => {
    generation += 1
    if (timer) clearTimeout(timer)
    timer = null
    button.disabled = false
  }

  const close = () => {
    stop()
    panel.hidden = true
  }

  cancelBtn?.addEventListener('click', close)

  button.addEventListener('click', async () => {
    stop()
    const mine = generation
    const baseUrl = options.baseUrl()
    if (!baseUrl) {
      panel.hidden = false
      setStatus('Enter the server URL first.', 'error')
      return
    }
    button.disabled = true
    panel.hidden = false
    codeEl.textContent = '…'
    qrEl.innerHTML = ''
    linkEl.textContent = ''
    setStatus('Asking the server for a code…')
    let start: PairingStart
    try {
      start = await startDevicePairing(baseUrl, options.deviceName(), 'companion', fetchImpl)
    } catch (error) {
      if (mine !== generation) return
      setStatus(error instanceof Error ? error.message : 'Could not start pairing.', 'error')
      button.disabled = false
      return
    }
    if (mine !== generation) return
    const link = approveUrl(baseUrl, start)
    codeEl.textContent = start.code
    qrEl.innerHTML = pairingQrSvg(link)
    linkEl.textContent = link
    setStatus(
      'Scan the QR code with a phone signed in to Oneirodex, or enter the code on Pair a device.',
    )
    const deadline = now() + start.expires_in * 1000
    const poll = async () => {
      if (mine !== generation) return
      if (now() > deadline) {
        setStatus('The code expired. Choose Pair with a code to get a new one.', 'error')
        button.disabled = false
        return
      }
      try {
        const result = await claimDevicePairing(baseUrl, start, fetchImpl)
        if (mine !== generation) return
        if (result.status === 'paired') {
          setStatus('Paired. Connecting…', 'success')
          button.disabled = false
          panel.hidden = true
          options.onPaired(baseUrl, result.token)
          return
        }
        if (result.status === 'expired') {
          setStatus('The code expired. Choose Pair with a code to get a new one.', 'error')
          button.disabled = false
          return
        }
      } catch {
        // A dropped poll is retried; the deadline still ends the wait.
      }
      timer = setTimeout(() => void poll(), interval)
    }
    timer = setTimeout(() => void poll(), interval)
  })

  return close
}
