import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { ListFeedsPanel } from './ListFeedsPanel'

afterEach(() => {
  vi.restoreAllMocks()
})

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify({ ok: true, ...(body as object) }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

test('makes a shelf feed, shows the links once and revokes it', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    if (init?.method === 'POST') {
      return json(
        {
          feed: {
            id: 3,
            kind: 'collection',
            collection_uuid: 's1',
            token_hint: 'abcdef',
            created_at: null,
            last_read_at: null,
          },
          rss_url: 'https://h/api/feeds/abcdef.rss',
          json_url: 'https://h/api/feeds/abcdef.json',
        },
        201,
      )
    }
    if (init?.method === 'DELETE') return json({ revoked: true })
    return json({ feeds: [] })
  })
  render(<ListFeedsPanel shelves={[{ uuid: 's1', name: 'Couch co-op' }]} />)
  await userEvent.selectOptions(await screen.findByLabelText('List'), 's1')
  await userEvent.click(screen.getByRole('button', { name: 'Make a feed link' }))
  expect(await screen.findByText('https://h/api/feeds/abcdef.rss')).toBeInTheDocument()
  expect(screen.getByText(/Couch co-op · link starting abcdef/)).toBeInTheDocument()
  const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
  expect(JSON.parse(String(post?.[1]?.body))).toEqual({ kind: 'collection', collection_uuid: 's1' })

  expect(screen.getByRole('button', { name: 'Copy RSS link' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Revoke' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Revoke link' }))
  await waitFor(() => expect(screen.queryByText(/link starting abcdef/)).not.toBeInTheDocument())
})
