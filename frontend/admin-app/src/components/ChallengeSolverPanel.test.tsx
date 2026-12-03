import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { ChallengeSolverPanel } from './ChallengeSolverPanel'
import { getJson, putJson, postJson } from '../api/adminApi'
vi.mock('../api/adminApi', () => ({ getJson: vi.fn(), putJson: vi.fn(), postJson: vi.fn() }))
afterEach(() => vi.resetAllMocks())
const challenge = {
  enabled: true,
  env_enabled: false,
  db_enabled: true,
  url: 'http://127.0.0.1:8191',
  provider: 'trawl',
  max_tier: 5,
}
const state = { challenge }

test('dirty solver cannot test; save never probes and test requires explicit action', async () => {
  vi.mocked(getJson).mockResolvedValue(state)
  vi.mocked(putJson).mockResolvedValue({ challenge: { ...challenge, max_tier: 6 } })
  vi.mocked(postJson).mockResolvedValue({ result: { probe_ok: true } })
  render(<ChallengeSolverPanel />)
  const tier = await screen.findByLabelText('Maximum solver tier')
  fireEvent.change(tier, { target: { value: '6' } })
  expect(screen.getByRole('button', { name: 'Test solver' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Save solver settings' }))
  expect(await screen.findByText(/Solver settings saved/)).toBeInTheDocument()
  expect(putJson).toHaveBeenCalledWith('/api/admin/features/challenge', {
    enabled: true,
    url: challenge.url,
    provider: 'trawl',
    max_tier: 6,
  })
  expect(postJson).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Test solver' }))
  expect(await screen.findByText('Solver connection successful.')).toBeInTheDocument()
  expect(postJson).toHaveBeenCalledWith('/api/admin/features/challenge/test')
})
