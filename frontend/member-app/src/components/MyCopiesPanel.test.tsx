import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { MyCopiesPanel } from './MyCopiesPanel'

afterEach(() => {
  vi.restoreAllMocks()
})

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify({ ok: true, ...(body as object) }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

test('lists copies with lending and adds a new one', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    if (init?.method === 'POST') {
      return json(
        {
          copy: { id: 2, game_uuid: 'g', kind: 'physical', condition: 'good', completeness: 'cib' },
        },
        201,
      )
    }
    return json({
      copies: [
        {
          id: 1,
          game_uuid: 'g',
          kind: 'physical',
          completeness: 'loose',
          price_paid: '10.00',
          currency: 'USD',
          lent_to: 'Sam',
          lent_on: '2026-12-01',
        },
      ],
    })
  })
  render(<MyCopiesPanel game={{ uuid: 'g', name: 'Game G' }} />)
  expect(await screen.findByText('Physical · Loose · 10.00 USD')).toBeInTheDocument()
  expect(screen.getByText('Lent to Sam since 2026-12-01')).toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Add a copy' }))
  await userEvent.selectOptions(screen.getByLabelText('Condition'), 'good')
  await userEvent.selectOptions(screen.getByLabelText('In the box'), 'cib')
  await userEvent.click(screen.getByRole('button', { name: 'Save copy' }))

  expect(await screen.findByText('Physical · Complete in box · Good')).toBeInTheDocument()
  const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')
  expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({
    kind: 'physical',
    condition: 'good',
    completeness: 'cib',
  })
})
