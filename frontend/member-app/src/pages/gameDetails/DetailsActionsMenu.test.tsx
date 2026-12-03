import { vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { ShellConfigProvider } from '@oneirodex/ui'
import { DetailsActionsMenu } from './DetailsActionsMenu'

const confirmAction = vi.fn()
vi.mock('@oneirodex/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@oneirodex/ui')>()),
  confirmAction: (...args: unknown[]) => confirmAction(...args),
}))

const sendResult = vi.fn()
const getJson = vi.fn()
vi.mock('../../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/client')>()),
  sendResult: (...args: unknown[]) => sendResult(...args),
  getJson: (...args: unknown[]) => getJson(...args),
}))

vi.mock('../../utils/toast', () => ({ showToast: vi.fn() }))

const game = {
  uuid: 'g-1',
  name: 'Celeste',
  is_admin: true,
  library_uuid: 'lib-a',
  library_platform: 'PCWIN',
}

function renderMenu({ enableDeleteOnDisk = true, onGameChanged = vi.fn() } = {}) {
  return render(
    <ShellConfigProvider value={{ role: 'admin', enableDeleteOnDisk }}>
      <MemoryRouter initialEntries={['/game_details/g-1']}>
        <Routes>
          <Route
            path="/game_details/:gameUuid"
            element={
              <DetailsActionsMenu
                game={game}
                pathRows={[]}
                setPathModal={vi.fn()}
                onGameChanged={onGameChanged}
              />
            }
          />
          <Route path="/library" element={<div>Library page</div>} />
        </Routes>
      </MemoryRouter>
    </ShellConfigProvider>,
  )
}

beforeEach(() => {
  confirmAction.mockReset()
  sendResult.mockReset()
  getJson.mockReset()
})

test('admin menu carries the tile menu actions, including delete from server', async () => {
  const user = userEvent.setup()
  renderMenu()
  await user.click(screen.getByRole('button', { name: 'More actions' }))
  for (const name of [
    'Edit details',
    'Edit images',
    'Refresh images',
    'Move to library',
    'Remove from library',
    'Delete from server',
    'Report an issue',
  ]) {
    expect(screen.getByRole('menuitem', { name: new RegExp(`^${name}`) })).toBeInTheDocument()
  }
})

test('delete from server is hidden when the server setting is off', async () => {
  const user = userEvent.setup()
  renderMenu({ enableDeleteOnDisk: false })
  await user.click(screen.getByRole('button', { name: 'More actions' }))
  expect(screen.queryByRole('menuitem', { name: 'Delete from server' })).toBeNull()
  expect(screen.getByRole('menuitem', { name: 'Remove from library' })).toBeInTheDocument()
})

test('delete from server confirms, deletes on disk and leaves for the library', async () => {
  const user = userEvent.setup()
  confirmAction.mockResolvedValue(true)
  sendResult.mockResolvedValue({ ok: true, status: 200, data: { success: true, message: 'Gone' } })
  renderMenu()
  await user.click(screen.getByRole('button', { name: 'More actions' }))
  await user.click(screen.getByRole('menuitem', { name: 'Delete from server' }))
  expect(confirmAction).toHaveBeenCalledWith(
    expect.objectContaining({ confirmLabel: 'Delete from server' }),
  )
  await waitFor(() => expect(screen.getByText('Library page')).toBeInTheDocument())
  expect(sendResult).toHaveBeenCalledWith(
    '/delete_full_game',
    expect.objectContaining({ method: 'POST', body: JSON.stringify({ game_uuid: 'g-1' }) }),
  )
})

test('cancelling the confirm deletes nothing', async () => {
  const user = userEvent.setup()
  confirmAction.mockResolvedValue(false)
  renderMenu()
  await user.click(screen.getByRole('button', { name: 'More actions' }))
  await user.click(screen.getByRole('menuitem', { name: 'Remove from library' }))
  await waitFor(() => expect(confirmAction).toHaveBeenCalled())
  expect(sendResult).not.toHaveBeenCalled()
})

test('move library lists other libraries and refreshes after a move', async () => {
  const user = userEvent.setup()
  const onGameChanged = vi.fn()
  getJson.mockResolvedValue([
    { uuid: 'lib-a', name: 'Current' },
    { uuid: 'lib-b', name: 'Archive' },
  ])
  confirmAction.mockResolvedValue(true)
  sendResult.mockResolvedValue({ ok: true, status: 200, data: { success: true } })
  renderMenu({ onGameChanged })
  await user.click(screen.getByRole('button', { name: 'More actions' }))
  await user.click(screen.getByRole('menuitem', { name: /^Move to library/ }))
  expect(await screen.findByRole('menuitem', { name: 'Archive' })).toBeInTheDocument()
  expect(screen.queryByRole('menuitem', { name: 'Current' })).toBeNull()
  await user.click(screen.getByRole('menuitem', { name: 'Archive' }))
  await waitFor(() => expect(onGameChanged).toHaveBeenCalled())
  expect(sendResult).toHaveBeenCalledWith(
    '/api/move_game_to_library',
    expect.objectContaining({
      body: JSON.stringify({ game_uuid: 'g-1', target_library_uuid: 'lib-b' }),
    }),
  )
})
