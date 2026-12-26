import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { createConsoleAddress, getConsoleLists } from '../consolesApi.js'
import { ConsolesPanel } from './ConsolesPanel'

vi.mock('../consolesApi.js')

test('makes an address for a console and shows it once', async () => {
  vi.mocked(getConsoleLists).mockResolvedValue([
    { key: 'switch', label: 'Nintendo Switch', file_name: 'switch.json' },
    { key: 'psp', label: 'PSP', file_name: 'psp.tsv' },
  ])
  vi.mocked(createConsoleAddress).mockResolvedValue('/api/console/abcd/')
  render(<ConsolesPanel />)
  await userEvent.type(await screen.findByLabelText('Console name'), 'Switch')
  await userEvent.click(screen.getByRole('button', { name: 'Create address' }))
  expect(createConsoleAddress).toHaveBeenCalledWith('Switch')
  expect(
    await screen.findByText(`${window.location.origin}/api/console/abcd/switch.json`),
  ).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.queryByText(/abcd/)).toBeNull()
})
