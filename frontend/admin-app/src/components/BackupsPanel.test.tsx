import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { BackupsPanel } from './BackupsPanel'

const getJson = vi.fn()
const postJson = vi.fn()
const putJson = vi.fn()
const deleteJson = vi.fn()
vi.mock('../api/adminApi', () => ({
  getJson: (...args: unknown[]) => getJson(...args),
  postJson: (...args: unknown[]) => postJson(...args),
  putJson: (...args: unknown[]) => putJson(...args),
  deleteJson: (...args: unknown[]) => deleteJson(...args),
}))

afterEach(() => {
  getJson.mockReset()
  postJson.mockReset()
  putJson.mockReset()
  deleteJson.mockReset()
})

const empty = {
  settings: {
    auto: true,
    every: 'day',
    weekday: 0,
    hour: 3,
    keep: 7,
    include_files: false,
    folder: '',
  },
  folder: '/config/backups',
  default_folder: '/config/backups',
  time_zone: 'UTC',
  next_run_at: '2026-12-27T03:00:00+00:00',
  last_error: null,
  last_error_at: null,
  backups: [],
  restore: { pending: null, last: null },
}

const row = {
  name: 'oneirodex-20261216-040000.dump',
  size_bytes: 2 * 1024 * 1024,
  created_at: '2026-12-16T04:00:00+00:00',
  has_files: false,
}

test('backs up now and lists the new file with a download link', async () => {
  getJson.mockResolvedValue(empty)
  postJson.mockResolvedValue({ ...empty, backups: [row], backup: row })
  render(<BackupsPanel />)
  expect(await screen.findByText('No backups in /config/backups yet.')).toBeTruthy()
  expect(screen.getByText(/Next automatic backup:/)).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Back up now' }))
  expect(await screen.findByText(`Saved ${row.name} (2.0 MB).`)).toBeTruthy()
  const link = screen.getByRole('link', { name: 'Download' })
  expect(link.getAttribute('href')).toBe(`/api/admin/backups/${row.name}`)
})

test('saves only the settings that changed', async () => {
  const weekly = { ...empty, settings: { ...empty.settings, every: 'week', weekday: 6 } }
  getJson.mockResolvedValue(empty)
  putJson.mockResolvedValue(weekly)
  render(<BackupsPanel />)
  const save = await screen.findByRole('button', { name: 'Save backup settings' })
  expect((save as HTMLButtonElement).disabled).toBe(true)
  expect(screen.queryByLabelText('Day')).toBeNull()
  await userEvent.selectOptions(screen.getByLabelText('How often'), 'week')
  await userEvent.selectOptions(screen.getByLabelText('Day'), 'Sunday')
  await userEvent.click(save)
  expect(putJson).toHaveBeenCalledWith('/api/admin/backups', { every: 'week', weekday: 6 })
  expect(await screen.findByText('Backup settings saved.')).toBeTruthy()
  expect((save as HTMLButtonElement).disabled).toBe(true)
})

test('a refused save keeps what was typed and says why', async () => {
  getJson.mockResolvedValue(empty)
  putJson.mockRejectedValue(new Error('/nas does not exist on the server.'))
  render(<BackupsPanel />)
  const folder = await screen.findByLabelText('Folder on the server')
  await userEvent.type(folder, '/nas')
  await userEvent.click(screen.getByRole('button', { name: 'Save backup settings' }))
  expect(await screen.findByText('/nas does not exist on the server.')).toBeTruthy()
  expect((folder as HTMLInputElement).value).toBe('/nas')
})

test('a restore is confirmed, then waits for a restart and can be cancelled', async () => {
  const one = { ...empty, backups: [row] }
  getJson.mockResolvedValue(one)
  postJson.mockResolvedValue({ ...one, restore: { pending: row.name, last: null } })
  deleteJson.mockResolvedValue(one)
  render(<BackupsPanel />)
  await userEvent.click(await screen.findByRole('button', { name: 'Restore' }))
  expect(postJson).not.toHaveBeenCalled()
  await userEvent.click(await screen.findByRole('button', { name: 'Restore at next restart' }))
  expect(postJson).toHaveBeenCalledWith('/api/admin/backup-restore', { name: row.name })
  await userEvent.click(await screen.findByRole('button', { name: 'Cancel restore' }))
  expect(deleteJson).toHaveBeenCalledWith('/api/admin/backup-restore')
  expect(await screen.findByText('Restore cancelled.')).toBeTruthy()
})

test('shows a failed backup', async () => {
  getJson.mockResolvedValue({
    ...empty,
    last_error: 'Cannot write to the backup folder /config/backups.',
    last_error_at: '2026-12-26T03:00:00+00:00',
  })
  render(<BackupsPanel />)
  expect((await screen.findByRole('alert')).textContent).toMatch(/Cannot write to the backup/)
})

test('deletes a backup', async () => {
  getJson.mockResolvedValue({ ...empty, backups: [row] })
  deleteJson.mockResolvedValue(empty)
  render(<BackupsPanel />)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
  expect(deleteJson).not.toHaveBeenCalled()
  await userEvent.click(await screen.findByRole('button', { name: 'Delete backup' }))
  expect(deleteJson).toHaveBeenCalledWith(`/api/admin/backups/${row.name}`)
  expect(await screen.findByText('No backups in /config/backups yet.')).toBeTruthy()
})
