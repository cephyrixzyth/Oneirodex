import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { BackupsPanel } from './BackupsPanel'

const getJson = vi.fn()
const postJson = vi.fn()
const deleteJson = vi.fn()
vi.mock('../api/adminApi', () => ({
  getJson: (...args: unknown[]) => getJson(...args),
  postJson: (...args: unknown[]) => postJson(...args),
  deleteJson: (...args: unknown[]) => deleteJson(...args),
}))

afterEach(() => {
  getJson.mockReset()
  postJson.mockReset()
  deleteJson.mockReset()
})

const empty = {
  folder: '/config/backups',
  keep: 7,
  auto: true,
  backups: [],
  restore_example: null,
  keyring_note: 'Back up your key ring files separately.',
}

const row = {
  name: 'oneirodex-20261216-040000.dump',
  size_bytes: 2 * 1024 * 1024,
  created_at: '2026-12-16T04:00:00+00:00',
}

test('backs up now and lists the new file with a download link', async () => {
  getJson.mockResolvedValue(empty)
  postJson.mockResolvedValue({
    ...empty,
    backups: [row],
    restore_example: 'pg_restore --clean ...',
    backup: row,
  })
  render(<BackupsPanel />)
  expect(await screen.findByText('No backups yet.')).toBeTruthy()
  expect(screen.getByText(/newest 7 are kept in \/config\/backups/)).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Back up now' }))
  expect(await screen.findByText(`Saved ${row.name} (2.0 MB).`)).toBeTruthy()
  const link = screen.getByRole('link', { name: 'Download' })
  expect(link.getAttribute('href')).toBe(`/api/admin/backups/${row.name}`)
  expect(screen.getByText('How to restore')).toBeTruthy()
})

test('deletes a backup', async () => {
  getJson.mockResolvedValue({ ...empty, backups: [row], restore_example: 'pg_restore ...' })
  deleteJson.mockResolvedValue(empty)
  render(<BackupsPanel />)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
  expect(deleteJson).not.toHaveBeenCalled()
  await userEvent.click(await screen.findByRole('button', { name: 'Delete backup' }))
  expect(deleteJson).toHaveBeenCalledWith(`/api/admin/backups/${row.name}`)
  expect(await screen.findByText('No backups yet.')).toBeTruthy()
})
