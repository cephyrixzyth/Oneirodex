import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as api from '../api/shelf'
import { searchGames } from '../api/collections'
import * as copies from '../api/copies'
import * as wishlist from '../api/wishlist'
import { ShellHarness } from '../testShell'
import { ShelfPage } from './ShelfPage'

vi.mock('../api/shelf')
vi.mock('../api/wishlist')
vi.mock('../api/copies', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  findBarcode: vi.fn(),
  addCopy: vi.fn(),
  removeCopy: vi.fn(),
  fetchSwaps: vi.fn(),
  askForSwap: vi.fn(),
}))
vi.mock('../api/collections')
const confirm = vi.hoisted(() => vi.fn(async () => true))
vi.mock('@oneirodex/ui', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  confirmAction: confirm,
}))

const copy = {
  id: 1,
  game_uuid: 'g1',
  game_name: 'Chrono Trigger',
  system: 'SNES',
  kind: 'physical' as const,
  edition: null,
  region: 'USA',
  condition: 'good',
  completeness: 'loose',
  price_paid: '40.00',
  value_now: '180.00',
  currency: 'USD',
  acquired_on: null,
  location: 'Attic',
  lent_to: null,
  lent_on: null,
  notes: null,
}
const console_ = {
  id: 5,
  name: 'Super Nintendo',
  kind: 'console',
  system: 'SNES',
  serial: 'SN-1',
  condition: null,
  price_paid: '90.00',
  value_now: null,
  currency: 'USD',
  acquired_on: null,
  location: null,
  lent_to: null,
  lent_on: null,
  notes: null,
  receipts: [{ id: 9, file_name: 'bill.pdf', media_type: 'application/pdf' }],
}
const key = {
  id: 3,
  title: 'Hades',
  store: 'Steam',
  note: null,
  added_by: 'mira',
  added_at: '2026-01-01T00:00:00+00:00',
  taken: false,
  taken_by: null,
  taken_at: null,
  taken_by_me: false,
  can_show: false,
  can_remove: false,
}

beforeEach(() => {
  vi.mocked(api.shelfCsvHref).mockImplementation((name) => `/api/me/shelf/${name}.csv`)
  vi.mocked(api.receiptHref).mockReturnValue('/receipt')
  vi.mocked(api.fetchShelf).mockResolvedValue({
    copies: [copy],
    hardware: [console_],
    duplicates: [],
    missing: [{ ...copy, missing: 'Box and manual' }],
    worth_over_time: [],
    insurance: {
      rows: [
        {
          type: 'game',
          name: 'Chrono Trigger',
          system: 'SNES',
          serial: null,
          condition: 'good',
          acquired_on: null,
          location: 'Attic',
          currency: 'USD',
          worth: '180.00',
          worth_is: 'value',
          receipts: 0,
        },
      ],
      unvalued: 1,
      totals: [{ currency: 'USD', amount: '270.00' }],
    },
  })
})
afterEach(() => {
  vi.resetAllMocks()
  confirm.mockResolvedValue(true)
})

function show(path: string, config = {}) {
  return render(
    <ShellHarness shell={config}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/shelf" element={<ShelfPage />} />
          <Route path="/shelf/series/:seriesId" element={<ShelfPage />} />
        </Routes>
      </MemoryRouter>
    </ShellHarness>,
  )
}

test('lists copies, and each report with its own spreadsheet', async () => {
  show('/shelf')
  const table = await screen.findByRole('table', { name: 'Everything on the shelf' })
  expect(within(table).getByRole('link', { name: 'Chrono Trigger' })).toHaveAttribute(
    'href',
    '/game_details/g1#copies',
  )
  expect(within(table).getByText('180.00 USD')).toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Missing parts 1' }))
  expect(screen.getByText('Box and manual')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Download spreadsheet' })).toHaveAttribute(
    'href',
    '/api/me/shelf/missing.csv',
  )

  await userEvent.click(screen.getByRole('button', { name: 'Insurance 1' }))
  expect(screen.getByText('Total 270.00 USD')).toBeInTheDocument()
  expect(screen.getByText(/1 item has no price/)).toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Doubles 0' }))
  expect(screen.getByText(/^No doubles/)).toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'Download spreadsheet' })).toBeNull()
})

test('adds hardware and a receipt', async () => {
  vi.mocked(api.saveHardware).mockResolvedValue(console_)
  show('/shelf?view=hardware')
  expect(await screen.findByRole('link', { name: 'bill.pdf' })).toBeInTheDocument()

  const file = new File(['%PDF-'], 'new.pdf', { type: 'application/pdf' })
  await userEvent.upload(screen.getByLabelText('Add a receipt for Super Nintendo'), file)
  expect(api.addReceipt).toHaveBeenCalledWith(5, file)

  await userEvent.click(screen.getByRole('button', { name: 'Add hardware' }))
  await userEvent.type(screen.getByLabelText('Name'), 'Game Boy')
  await userEvent.selectOptions(screen.getByLabelText('Kind'), 'handheld')
  await userEvent.type(screen.getByLabelText('Worth today'), '60')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(api.saveHardware).toHaveBeenCalledWith(null, {
    kind: 'handheld',
    name: 'Game Boy',
    value_now: '60',
  })
  await waitFor(() => expect(screen.queryByLabelText('Name')).toBeNull())
})

test('keeps the form and says why when hardware cannot be saved', async () => {
  vi.mocked(api.saveHardware).mockRejectedValue(new Error('Price must be a number'))
  show('/shelf?view=hardware')
  await userEvent.click(await screen.findByRole('button', { name: 'Edit' }))
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText(/Price must be a number/)).toBeInTheDocument()
  expect(screen.getByLabelText('Name')).toHaveValue('Super Nintendo')
})

test('shows a key only to whoever takes it', async () => {
  vi.mocked(api.fetchKeys).mockResolvedValue({ keys: [key], stores: ['Steam', 'GOG'] })
  vi.mocked(api.takeKey).mockResolvedValue('QWERT-12345')
  show('/shelf?view=keys')
  await screen.findByText('Hades')
  expect(screen.queryByRole('button', { name: 'Show key' })).toBeNull()
  vi.mocked(api.fetchKeys).mockResolvedValue({
    keys: [{ ...key, taken: true, taken_by: 'me', taken_by_me: true, can_show: true }],
    stores: ['Steam'],
  })
  await userEvent.click(screen.getByRole('button', { name: 'Take key' }))
  expect(await screen.findByText('QWERT-12345')).toBeInTheDocument()
  expect(await screen.findByRole('heading', { name: 'Taken' })).toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Put back' }))
  expect(api.returnKey).toHaveBeenCalledWith(3)
  await waitFor(() => expect(screen.queryByText('QWERT-12345')).toBeNull())
})

test('a child account has no spare keys view', async () => {
  show('/shelf?view=keys', { role: 'child' })
  expect(await screen.findByRole('table')).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Spare keys' })).toBeNull()
  expect(api.fetchKeys).not.toHaveBeenCalled()
})

test('a librarian looks up series until none are waiting', async () => {
  vi.mocked(api.fetchSeriesList).mockResolvedValue({
    series: [{ id: 2, name: 'Halo', have: 2, missing: 3, cover_url: null }],
    waiting: 12,
  })
  vi.mocked(api.findSeries)
    .mockResolvedValueOnce({ looked_up: 8, waiting: 4 })
    .mockResolvedValueOnce({ looked_up: 4, waiting: 0 })
  show('/shelf?view=series', { isLibrarian: true })
  expect(await screen.findByText('2 of 5')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Look up now' }))
  await waitFor(() => expect(api.findSeries).toHaveBeenCalledTimes(2))
})

test('puts a missing part of a series on the wishlist', async () => {
  vi.mocked(api.fetchSeries).mockResolvedValue({
    id: 2,
    name: 'Halo',
    have: 1,
    missing: 1,
    games: [
      { igdb_id: 1, name: 'Halo', date: '2001-11-15', state: 'have', uuid: 'h1', cover_url: null },
      {
        igdb_id: 2,
        name: 'Halo 2',
        date: '2004-11-09',
        state: 'missing',
        uuid: null,
        cover_url: null,
      },
    ],
  })
  vi.mocked(wishlist.fetchRequests).mockResolvedValue({ requests: [] })
  show('/shelf/series/2')
  const add = await screen.findByRole('button', { name: 'Add Halo 2 to wishlist' })
  vi.mocked(wishlist.fetchRequests).mockResolvedValue({
    requests: [{ id: 1, title: 'Halo 2', status: 'pending' }],
  })
  await userEvent.click(add)
  expect(wishlist.createRequest).toHaveBeenCalledWith({ title: 'Halo 2' })
  await waitFor(() => expect(add).toBeDisabled())
  expect(add).toHaveTextContent('On your wishlist')
})

const answer = {
  code: '0045496590420',
  title: null,
  system: null,
  game: null,
  source: null,
  mine: 0,
  online: false,
}

test('scans boxes one after another, with what the pile has in common', async () => {
  const user = userEvent.setup()
  vi.mocked(copies.findBarcode)
    .mockResolvedValueOnce({ ...answer, title: 'Odyssey', game: { uuid: 'g9', name: 'Odyssey' } })
    .mockResolvedValueOnce({ ...answer, code: '96385074', mine: 1 })
  vi.mocked(copies.addCopy).mockImplementation(
    async (fields) =>
      ({ id: 7, title: fields.title ?? 'Odyssey', game_uuid: null, ...fields }) as never,
  )
  vi.mocked(searchGames).mockResolvedValue([{ uuid: 'g2', name: 'Rare Game' }])
  show('/shelf?view=scan')
  await user.type(await screen.findByLabelText('Where it lives'), 'Hall')
  await user.type(screen.getByLabelText('Barcode'), '045496590420{Enter}')
  await user.click(await screen.findByRole('button', { name: 'Add this game' }))
  expect(copies.addCopy).toHaveBeenCalledWith({
    kind: 'physical',
    completeness: 'cib',
    location: 'Hall',
    game_uuid: 'g9',
    barcode: '0045496590420',
  })
  // The field is empty and ready for the next box.
  await waitFor(() => expect(screen.getByLabelText('Barcode')).toHaveValue(''))
  await user.type(screen.getByLabelText('Barcode'), '96385074{Enter}')
  expect(await screen.findByText(/You have a copy with this barcode/)).toBeInTheDocument()
  await user.type(screen.getByLabelText('Game'), 'Rare{Enter}')
  await user.click(await screen.findByRole('button', { name: 'Rare Game' }))
  expect(copies.addCopy).toHaveBeenLastCalledWith(
    expect.objectContaining({ game_uuid: 'g2', barcode: '96385074' }),
  )
})

test('asks for a copy on the swap list, and not for your own', async () => {
  const user = userEvent.setup()
  const swap = {
    id: 1,
    game_uuid: null,
    game_name: 'Boxed Oddity',
    system: 'Vectrex',
    kind: 'physical',
    edition: null,
    region: null,
    condition: 'good',
    completeness: null,
    grade_game: null,
    grade_box: 'poor',
    grade_manual: null,
    graded_by: null,
    grade: null,
    swap_note: 'A racing game',
    mine: false,
    owner: 'mira',
    photos: [],
  }
  vi.mocked(copies.fetchSwaps).mockResolvedValue([
    swap,
    { ...swap, id: 2, game_name: 'Mine', mine: true, owner: null },
  ])
  vi.mocked(copies.askForSwap).mockResolvedValue(undefined)
  show('/shelf?view=swaps')
  expect(await screen.findByText('Physical · Good · box poor · from mira')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'I would like this' }))
  await user.type(screen.getByLabelText('What do you offer?'), 'F-Zero')
  await user.click(screen.getByRole('button', { name: 'Send' }))
  expect(copies.askForSwap).toHaveBeenCalledWith(1, 'F-Zero')
  expect(await screen.findByRole('button', { name: 'Asked' })).toBeDisabled()
})
