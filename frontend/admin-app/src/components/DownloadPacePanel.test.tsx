import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { DownloadPacePanel } from './DownloadPacePanel'
import { getJson, postJson } from '../api/adminApi'

vi.mock('../api/adminApi', () => ({ getJson: vi.fn(), postJson: vi.fn() }))

const settings = {
  limit_mb: 0,
  hours_from: '',
  hours_to: '',
  hours_limit_mb: 0,
  while_playing: 'off',
  playing_limit_mb: 2,
}

test('saves a limit and what happens while someone plays', async () => {
  vi.mocked(getJson).mockResolvedValue({ settings })
  vi.mocked(postJson).mockResolvedValue({
    settings: { ...settings, limit_mb: 10, while_playing: 'slow' },
  })
  render(<DownloadPacePanel />)
  const limit = await screen.findByLabelText('Limit (MB a second)')
  expect(limit).toHaveValue(null)
  await userEvent.type(limit, '10')
  expect(screen.queryByLabelText(/Limit while someone is playing/)).toBeNull()
  await userEvent.selectOptions(screen.getByLabelText('While someone is playing'), 'slow')
  expect(screen.getByLabelText(/Limit while someone is playing/)).toHaveValue(2)
  await userEvent.click(screen.getByRole('button', { name: 'Save download speed' }))
  expect(postJson).toHaveBeenCalledWith('/api/admin/download-pace', {
    limit_mb: '10',
    hours_from: '',
    hours_to: '',
    hours_limit_mb: '',
    while_playing: 'slow',
    playing_limit_mb: '2',
  })
  expect(await screen.findByText(/^Saved\./)).toBeInTheDocument()
})
