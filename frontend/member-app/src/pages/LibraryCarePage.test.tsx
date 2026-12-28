import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as api from '../api/libraryCare'
import * as filters from '../api/savedFilters'
import { PinnedViews } from '../chrome/PinnedViews'
import { removeGame } from '../components/gameMenu/gameMenuActions'
import { ShellHarness } from '../testShell'
import { CareFacts } from './gameDetails/CareFacts'
import { DetailsGuard } from './gameDetails/DetailsGuard'
import { LibraryCarePage } from './LibraryCarePage'

vi.mock('../api/libraryCare')
vi.mock('../api/savedFilters', async () => ({
  ...(await vi.importActual<typeof filters>('../api/savedFilters')),
  fetchFilterFields: vi.fn(),
  fetchSavedFilters: vi.fn(),
}))
vi.mock('../components/gameMenu/gameMenuActions', () => ({ removeGame: vi.fn() }))

const leaving = {
  games: [
    {
      uuid: 'g1',
      name: 'Forgotten',
      size: 50 * 1024 ** 3,
      leaves_at: '2026-01-02T00:00:00+00:00',
      ready: true,
      last_played_at: null,
    },
    {
      uuid: 'g2',
      name: 'Waiting',
      size: 1024 ** 3,
      leaves_at: '2099-01-02T00:00:00+00:00',
      ready: false,
      last_played_at: '2020-01-02T00:00:00+00:00',
    },
  ],
  kept: [{ uuid: 'g3', name: 'Mine', until: '2099-01-02T00:00:00+00:00' }],
}

beforeEach(() => {
  vi.mocked(api.fetchLeaving).mockResolvedValue(leaving)
  vi.mocked(api.fetchContentWarnings).mockResolvedValue({
    topics: [
      { id: 'violence', label: 'Violence' },
      { id: 'fear', label: 'Horror and fear' },
    ],
    chosen: ['violence'],
  })
  vi.mocked(api.fetchCleanupRules).mockResolvedValue([])
  vi.mocked(api.fetchAutomation).mockResolvedValue({
    rules: [
      {
        id: 1,
        name: 'Old rule',
        trigger: 'added',
        tree: null,
        action: 'collect',
        collection_id: 9,
        enabled: true,
        problem: 'Its collection is gone',
        done: 3,
      },
    ],
    triggers: [
      { id: 'added', label: 'A game is added' },
      { id: 'finished', label: 'Somebody finishes a game' },
    ],
    actions: [
      { id: 'collect', label: 'Put it in a collection', collection: true },
      { id: 'tell_admins', label: 'Tell the admins', collection: false },
    ],
    collections: [{ id: 4, name: 'Party' }],
  })
  vi.mocked(filters.fetchFilterFields).mockResolvedValue([
    { field: 'content_topic', kind: 'enum_list', values: ['blood'], labels: { blood: 'Gore' } },
  ])
})
afterEach(() => vi.clearAllMocks())

const show = (shell: Record<string, unknown> = {}) =>
  render(
    <MemoryRouter>
      <ShellHarness shell={shell}>
        <LibraryCarePage />
      </ShellHarness>
    </MemoryRouter>,
  )

test('a member keeps a game and chooses warnings, but cannot delete or see rules', async () => {
  show()
  await userEvent.click(await screen.findByRole('button', { name: 'Keep Forgotten' }))
  expect(api.keepGame).toHaveBeenCalledWith('g1')
  expect(screen.queryByRole('button', { name: 'Delete Forgotten' })).toBeNull()
  expect(screen.queryByText('Clean-up rules')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Stop keeping Mine' }))
  expect(api.stopKeeping).toHaveBeenCalledWith('g3')
  await userEvent.click(screen.getByRole('checkbox', { name: 'Horror and fear' }))
  expect(api.saveContentWarnings).toHaveBeenCalledWith(['violence', 'fear'])
})

test('an admin deletes only what had its time, and adds a clean-up rule', async () => {
  vi.mocked(api.previewCleanup).mockResolvedValue({ count: 2, size: 60 * 1024 ** 3 })
  show({ isAdmin: true, enableDeleteOnDisk: true })
  await userEvent.click(await screen.findByRole('button', { name: 'Delete Forgotten' }))
  expect(removeGame).toHaveBeenCalledWith(leaving.games[0], { fromDisk: true })
  expect(screen.queryByRole('button', { name: 'Delete Waiting' })).toBeNull()

  await userEvent.click(screen.getByRole('button', { name: 'Add a clean-up rule' }))
  await userEvent.type(screen.getByLabelText('Name'), 'Big ones')
  await userEvent.click(screen.getByRole('button', { name: 'Only some games' }))
  expect(screen.getByRole('checkbox', { name: 'Gore' })).toBeChecked()
  await userEvent.click(screen.getByRole('button', { name: 'What would it list?' }))
  expect(await screen.findByText(/2 games, 60 GB/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Save rule' }))
  expect(api.saveCleanupRule).toHaveBeenCalledWith(
    {
      name: 'Big ones',
      tree: { op: 'and', nodes: [{ field: 'content_topic', value: ['blood'] }] },
      unplayed_months: 24,
      min_size_gb: 10,
      grace_days: 30,
      enabled: true,
    },
    undefined,
  )
})

test('an admin sees a broken rule and writes a new one', async () => {
  show({ isAdmin: true })
  const card = await screen.findByRole('region', { name: 'When this, then that' })
  expect(await within(card).findByText('Its collection is gone')).toBeInTheDocument()
  await userEvent.click(within(card).getByRole('button', { name: 'Add a rule' }))
  await userEvent.type(within(card).getByLabelText('Name'), 'Party shelf')
  await userEvent.selectOptions(within(card).getByLabelText('Collection'), 'Party')
  await userEvent.click(within(card).getByRole('button', { name: 'Save rule' }))
  expect(api.saveAutomationRule).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'Party shelf', action: 'collect', collection_id: 4 }),
    undefined,
  )
})

test('a librarian locks a detail and puts an old one back', async () => {
  vi.mocked(api.fetchDetailsHistory).mockResolvedValue({
    fields: [{ field: 'name', label: 'Title', locked: false, from: 'IGDB' }],
    changes: [
      {
        id: 8,
        field: 'genres',
        label: 'Genres',
        old: ['RPG', 'Puzzle'],
        new: [],
        by: 'Steam',
        at: '2026-12-01T10:00:00+00:00',
      },
    ],
  })
  render(<DetailsGuard gameUuid="g1" />, { wrapper: ShellHarness as any })
  await userEvent.click(await screen.findByRole('checkbox', { name: 'Lock title' }))
  expect(api.lockField).toHaveBeenCalledWith('g1', 'name', true)
  expect(screen.getByText(/“RPG, Puzzle” became nothing/)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: /Put back the genres/ }))
  expect(api.undoChange).toHaveBeenCalledWith('g1', 8)
})

test('a warning the member asked for stands out', () => {
  render(
    <MemoryRouter>
      <dl>
        <CareFacts
          topics={[
            { id: 'violence', label: 'Violence', warn: false },
            { id: 'fear', label: 'Horror and fear', warn: true },
          ]}
          features={['Subtitles']}
        />
      </dl>
    </MemoryRouter>,
  )
  expect(screen.getByText('Warning: Horror and fear')).toBeInTheDocument()
  expect(screen.getByText('Violence')).toBeInTheDocument()
  expect(screen.getByText('Subtitles')).toBeInTheDocument()
})

test('pinned filters show in the menu and follow changes', async () => {
  const row = {
    id: 1,
    name: 'Co-op',
    tree: { field: 'name', value: 'x' },
    is_collection: false,
    pinned: true,
    created: null,
    updated: null,
  }
  vi.mocked(filters.fetchSavedFilters).mockResolvedValue([row, { ...row, id: 2, pinned: false }])
  render(
    <MemoryRouter initialEntries={[filters.filterHref(row.tree)]}>
      <PinnedViews folded={false} onToggle={vi.fn()} />
    </MemoryRouter>,
  )
  expect(await screen.findByRole('link', { name: 'Co-op' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getAllByRole('link')).toHaveLength(1)
  vi.mocked(filters.fetchSavedFilters).mockResolvedValue([])
  window.dispatchEvent(new Event(filters.SAVED_FILTERS_CHANGED))
  await waitFor(() => expect(screen.queryByRole('link')).toBeNull())
})
