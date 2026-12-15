import { vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { PairDevicePage } from './PairDevicePage'
import * as api from '../api/pairing'
import { ShellHarness } from '../testShell'

vi.mock('../api/pairing', () => ({
  lookupPairing: vi.fn(),
  approvePairing: vi.fn(),
}))

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ShellHarness>
        <PairDevicePage />
      </ShellHarness>
    </MemoryRouter>,
  )
}

test('a QR link looks the code up and pairs on confirm', async () => {
  vi.mocked(api.lookupPairing).mockResolvedValue({
    device_name: 'Living room TV',
    preset: 'thin',
    code: 'ABCD-2345',
  })
  vi.mocked(api.approvePairing).mockResolvedValue({
    device_name: 'Living room TV',
    approved: true,
  })
  renderAt('/pair?code=ABCD2345')
  expect(await screen.findByText('Living room TV')).toBeInTheDocument()
  expect(api.lookupPairing).toHaveBeenCalledWith('ABCD2345')
  await userEvent.click(screen.getByRole('button', { name: 'Pair this device' }))
  expect(api.approvePairing).toHaveBeenCalledWith('ABCD-2345')
  expect(await screen.findByText(/is paired/)).toBeInTheDocument()
})

test('typing a code works without a link', async () => {
  vi.mocked(api.lookupPairing).mockResolvedValue({
    device_name: 'Deck',
    preset: 'companion',
    code: 'WXYZ-6789',
  })
  renderAt('/pair')
  const continueButton = screen.getByRole('button', { name: 'Continue' })
  expect(continueButton).toBeDisabled()
  await userEvent.type(screen.getByLabelText('Pairing code'), 'wxyz-6789')
  await userEvent.click(continueButton)
  expect(api.lookupPairing).toHaveBeenCalledWith('wxyz-6789')
  expect(await screen.findByText('Deck')).toBeInTheDocument()
})
