import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { getJson } from '../../api/adminApi'
import { ScanDrawer } from './ScanDrawer'

vi.mock('../../api/adminApi', () => ({
  getJson: vi.fn(),
  postJson: vi.fn(),
}))

const ROOT = { id: 'r1', label: 'Games', path: '/storage', default: true, exists: true, read: true }

beforeEach(() => {
  vi.mocked(getJson).mockReset()
  vi.mocked(getJson).mockImplementation(async (url: string) => {
    if (url === '/api/get_libraries') return [{ uuid: 'lib-1', name: 'NES' }]
    if (url === '/api/library_roots') return { roots: [ROOT] }
    if (url.startsWith('/api/browse_folders_ss')) {
      const path = new URLSearchParams(url.split('?')[1]).get('path') || ''
      return path ? [] : [{ name: 'nes', isDir: true }]
    }
    throw new Error(`unexpected ${url}`)
  })
})

function renderDrawer(onClose = vi.fn()) {
  render(
    <MemoryRouter>
      <ScanDrawer library={{ uuid: 'lib-1', name: 'NES' } as never} onClose={onClose} />
    </MemoryRouter>,
  )
  return onClose
}

test('choosing a folder in the picker keeps the scan drawer open', async () => {
  const user = userEvent.setup()
  const onClose = renderDrawer()

  await user.click(await screen.findByRole('button', { name: 'Browse folders' }))
  await user.click(await screen.findByRole('button', { name: /nes/i }))
  await user.click(await screen.findByRole('button', { name: 'Use this folder' }))

  await waitFor(() => expect(screen.queryByText('Choose a scan folder')).not.toBeInTheDocument())
  expect(onClose).not.toHaveBeenCalled()
  expect(screen.getByRole('dialog', { name: 'Scan NES' })).toBeInTheDocument()
  expect(document.getElementById('od-scan-folder')).toHaveValue('nes')
})

test('a click on the dimmed backdrop still closes the drawer', async () => {
  const user = userEvent.setup()
  const onClose = renderDrawer()
  await screen.findByRole('button', { name: 'Browse folders' })

  await user.click(document.querySelector('.od-scan-drawer') as HTMLElement)
  expect(onClose).toHaveBeenCalledTimes(1)
})
