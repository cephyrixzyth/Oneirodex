import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { getJson, postJson } from '../api/adminApi'
import { AccessFeaturesPanel } from './AccessFeaturesPanel'

vi.mock('../api/adminApi', () => ({ getJson: vi.fn(), postJson: vi.fn() }))

test('shows what is left and fetches the next games', async () => {
  vi.mocked(getJson).mockResolvedValue({ known: 5, unchecked: 30 })
  vi.mocked(postJson).mockResolvedValue({ checked: 24, failed: 1, remaining: 5 })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AccessFeaturesPanel />
    </QueryClientProvider>,
  )
  expect(await screen.findByText(/30 not checked yet/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Fetch next 25' }))
  expect(await screen.findByText(/Checked 24\. Steam had nothing on 1\./)).toBeInTheDocument()
})
