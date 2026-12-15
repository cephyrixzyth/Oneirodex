import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { AgeRatingsPanel } from './AgeRatingsPanel'

afterEach(() => {
  vi.restoreAllMocks()
})

function json(body: unknown) {
  return new Response(JSON.stringify({ ok: true, ...(body as object) }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

test('shows counts and fetches the next batch', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    if (init?.method === 'POST') {
      return json({
        checked: 50,
        rated: 41,
        failed: 0,
        remaining: 10,
        status: { rated: 141, unrated: 9, unchecked: 10 },
      })
    }
    return json({ status: { rated: 100, unrated: 0, unchecked: 60 } })
  })
  render(<AgeRatingsPanel />)
  expect(await screen.findByText(/100 rated/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Fetch next 50' }))
  expect(await screen.findByText('Checked 50, 41 had a rating.')).toBeInTheDocument()
  expect(screen.getByText(/10 not\s+checked yet/)).toBeInTheDocument()
  expect(String(fetchMock.mock.calls[1][0])).toContain('/api/library_tools/age_ratings')
})
