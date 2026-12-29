import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { ShellHarness } from '../testShell'
import { ScreensPanel } from './ScreensPanel'

const api = vi.hoisted(() => ({
  fetchScreens: vi.fn(),
  createScreen: vi.fn(),
  removeScreen: vi.fn(),
}))
vi.mock('../api/screens', () => api)

beforeEach(() => {
  vi.clearAllMocks()
  api.fetchScreens.mockResolvedValue([])
})

test('a new address is shown once, with the picture for a display without a browser', async () => {
  api.createScreen.mockResolvedValue({
    screen: { id: 4, kind: 'panel', token_hint: 'abc', last_read_at: null },
    token: 'abcdef',
  })
  render(
    <ShellHarness router viewer={{ userId: 1 }}>
      <ScreensPanel />
    </ShellHarness>,
  )
  fireEvent.change(screen.getByLabelText('For'), { target: { value: 'panel' } })
  fireEvent.click(screen.getByRole('button', { name: 'Make an address' }))
  expect(
    await screen.findByText(`${window.location.origin}/static/screen.html#panel/abcdef`),
  ).toBeInTheDocument()
  expect(screen.getByText(/\/api\/screens\/abcdef\/picture\.jpg/)).toBeInTheDocument()
  expect(api.createScreen).toHaveBeenCalledWith('panel')
})
