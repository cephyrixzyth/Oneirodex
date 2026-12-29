import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { ShellHarness } from '../../testShell'
import { PlaytimeImport } from './PlaytimeImport'
import { ShelfImport } from './ShelfImport'

const api = vi.hoisted(() => ({
  importShelf: vi.fn(),
  importPlaytime: vi.fn(),
  fetchImportedPlaytime: vi.fn(),
  removeImportedPlaytime: vi.fn(),
}))
vi.mock('../../api/sheets', () => api)

const file = (text: string) => {
  const made = new File([text], 'mine.csv', { type: 'text/csv' })
  made.text = () => Promise.resolve(text)
  return made
}

beforeEach(() => {
  vi.clearAllMocks()
  api.fetchImportedPlaytime.mockResolvedValue({ games: 0, seconds: 0 })
})

test('a spreadsheet is shown before it goes on the shelf', async () => {
  api.importShelf.mockResolvedValue({
    total: 2,
    adding: 1,
    in_library: 1,
    skipping: 1,
    unread: 1,
    ignored: ['mood'],
    rows: [
      { row: 2, title: 'Kart', system: 'SNES', game_uuid: 'g', unread: ['paid: abc'], why: null },
      { row: 3, title: 'Twin', system: null, why: 'Already on your shelf' },
    ],
  })
  const onAdded = vi.fn()
  render(<ShelfImport onAdded={onAdded} />)
  fireEvent.change(screen.getByLabelText('Choose a CSV file'), {
    target: { files: [file('Title')] },
  })
  expect(
    await screen.findByText('Kart, SNES: in the library; could not read paid: abc'),
  ).toBeInTheDocument()
  expect(screen.getByText('Twin: left out. Already on your shelf.')).toBeInTheDocument()
  expect(api.importShelf).toHaveBeenCalledWith('Title', false)
  fireEvent.click(screen.getByRole('button', { name: 'Add 1 copy' }))
  expect(await screen.findByText('Added 1 copy.')).toBeInTheDocument()
  expect(api.importShelf).toHaveBeenLastCalledWith('Title', true)
  expect(onAdded).toHaveBeenCalled()
})

test('bare numbers are only read once the member says what they count', async () => {
  const empty = {
    total: 0,
    changed: 0,
    seconds: 0,
    skipping: 0,
    unit: null,
    games: [],
    skipped: [],
  }
  api.importPlaytime.mockResolvedValueOnce({ ...empty, needs_unit: true })
  render(
    <ShellHarness router viewer={{ userId: 1 }}>
      <PlaytimeImport onChanged={() => {}} />
    </ShellHarness>,
  )
  fireEvent.change(screen.getByLabelText('Choose a CSV file'), {
    target: { files: [file('Name')] },
  })
  const minutes = await screen.findByRole('button', { name: 'minutes' })
  expect(screen.queryByRole('button', { name: /^Read in/ })).toBeNull()
  api.importPlaytime.mockResolvedValue({
    ...empty,
    needs_unit: false,
    total: 1,
    seconds: 5400,
    games: [{ game_uuid: 'g', title: 'Kart', system: 'SNES', seconds: 5400, before: 3600 }],
  })
  fireEvent.click(minutes)
  expect(await screen.findByText(/Kart, SNES: 1.5 hours \(was 1 hour\)/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Read in 1 game' }))
  await waitFor(() => expect(api.importPlaytime).toHaveBeenLastCalledWith('Name', true, 'minutes'))
})
