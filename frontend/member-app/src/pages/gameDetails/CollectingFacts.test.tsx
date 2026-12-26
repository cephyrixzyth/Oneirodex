import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, test, vi } from 'vitest'
import { fetchGameCollecting } from '../../api/shelf'
import { CollectingFacts } from './CollectingFacts'

vi.mock('../../api/shelf')

const show = () =>
  render(
    <MemoryRouter>
      <dl>
        <CollectingFacts gameUuid="g1" />
      </dl>
    </MemoryRouter>,
  )

test('links the series and says the cache has seen it', async () => {
  vi.mocked(fetchGameCollecting).mockResolvedValue({
    series: [{ id: 2, name: 'Halo', have: 1, missing: 4 }],
    lan_cache: { bytes: 0, last_used_at: null },
  })
  show()
  expect(await screen.findByRole('link', { name: 'Halo' })).toHaveAttribute(
    'href',
    '/shelf/series/2',
  )
  expect(screen.getByText(/4 missing/)).toBeInTheDocument()
  expect(screen.getByText('Seen')).toBeInTheDocument()
})

test('adds nothing when the server has nothing', async () => {
  vi.mocked(fetchGameCollecting).mockRejectedValue(new Error('offline'))
  show()
  await Promise.resolve()
  expect(screen.queryByText('Series')).toBeNull()
})
