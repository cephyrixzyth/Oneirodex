import { afterEach, expect, test, vi } from 'vitest'

import { apiFetch, configureApiFetch } from './apiFetch.js'
import { csrfHeaders, getCsrfToken } from './csrf.js'

afterEach(() => {
  configureApiFetch({ onUnauthorized: null })
  vi.unstubAllGlobals()
})

test('refreshes one expired CSRF signature for concurrent writes', async () => {
  document.head.innerHTML = '<meta name="csrf-token" content="expired">'
  let refreshes = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input, init) => {
      if (String(input).includes('csrf_only=1')) {
        refreshes++
        return Response.json({ csrf_token: 'fresh' })
      }
      return new Headers(init?.headers).get('X-CSRFToken') === 'fresh'
        ? Response.json({ ok: true })
        : Response.json({ error: 'The CSRF token has expired.' }, { status: 400 })
    }),
  )
  const request = () => apiFetch('/api/test', { method: 'POST', headers: csrfHeaders() })
  const responses = await Promise.all([request(), request()])
  expect(responses.every((response) => response.ok)).toBe(true)
  expect(refreshes).toBe(1)
  expect(getCsrfToken()).toBe('fresh')
})

test('leaves other 400 answers alone', async () => {
  const fetchMock = vi.fn(async () => Response.json({ error: 'Bad name' }, { status: 400 }))
  vi.stubGlobal('fetch', fetchMock)
  const response = await apiFetch('/api/test', { method: 'POST', headers: csrfHeaders() })
  expect(response.status).toBe(400)
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

test('reports a 401 from an API path to the registered handler only', async () => {
  const onUnauthorized = vi.fn()
  configureApiFetch({ onUnauthorized })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('', { status: 401 })),
  )
  await apiFetch('/static/thing.json')
  await apiFetch('https://elsewhere.example/api/thing')
  expect(onUnauthorized).not.toHaveBeenCalled()
  await apiFetch('/api/thing')
  await apiFetch('/admin/api/thing')
  expect(onUnauthorized).toHaveBeenCalledTimes(2)
})
