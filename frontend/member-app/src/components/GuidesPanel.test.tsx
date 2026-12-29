import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { GuidesPanel, placeText } from './GuidesPanel'
import * as api from '../api/guides'

vi.mock('../api/guides', async (original) => ({
  ...(await original<typeof api>()),
  fetchGuides: vi.fn(),
  fetchGuideText: vi.fn(),
  fetchBook: vi.fn(),
  fetchChapter: vi.fn(),
  saveGuideBookmarks: vi.fn((_game, _id, marks) => Promise.resolve(marks)),
  saveGuidePlace: vi.fn(() => Promise.resolve()),
  addGuide: vi.fn(() => Promise.resolve()),
}))

const text = { id: 1, title: 'Full FAQ', kind: 'text' as const, size_bytes: 10, place: 0.5 }
const pdf = { id: 2, title: 'Map', kind: 'pdf' as const, size_bytes: 10, place: 7 }

function show(canEdit = false) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <GuidesPanel gameUuid="g" canEdit={canEdit} />
    </QueryClientProvider>,
  )
}

test('says where you are in words', () => {
  expect(placeText({ ...text, place: null })).toBe('Not started')
  expect(placeText(text)).toBe('50% read')
  expect(placeText({ ...text, place: 1 })).toBe('Read to the end')
  expect(placeText(pdf)).toBe('On page 7')
  expect(placeText({ ...pdf, kind: 'epub', place: 1.4 })).toBe('In chapter 2')
})

test('a text opens where it was left and remembers how far you got', async () => {
  vi.mocked(api.fetchGuides).mockResolvedValue([text])
  vi.mocked(api.fetchGuideText).mockResolvedValue('Part one')
  const heights = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(1100)
  const window100 = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100)
  show()
  await userEvent.click(await screen.findByRole('button', { name: /Full FAQ/ }))
  await screen.findByText('Part one')
  const page = screen.getByRole('document')
  expect(page.scrollTop).toBe(500)
  page.scrollTop = 800
  fireEvent.scroll(page)
  await userEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(api.saveGuidePlace).toHaveBeenCalledWith('g', 1, 0.8)
  heights.mockRestore()
  window100.mockRestore()
})

test('a PDF opens at its page, and the page number is remembered', async () => {
  vi.mocked(api.fetchGuides).mockResolvedValue([pdf])
  show()
  await userEvent.click(await screen.findByRole('button', { name: /Map/ }))
  expect(screen.getByTitle('Map')).toHaveAttribute('src', '/api/games/g/guides/2/pdf#page=7')
  fireEvent.change(screen.getByLabelText('I am on page'), { target: { value: '12' } })
  await userEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(api.saveGuidePlace).toHaveBeenLastCalledWith('g', 2, 12)
})

test('only librarians see an empty panel, and can add a file', async () => {
  vi.mocked(api.fetchGuides).mockResolvedValue([])
  const { container, unmount } = show()
  await waitFor(() => expect(api.fetchGuides).toHaveBeenCalled())
  expect(container).toBeEmptyDOMElement()
  unmount()
  show(true)
  await screen.findByRole('button', { name: 'Add a walkthrough' })
  const file = new File(['x'], 'guide.txt', { type: 'text/plain' })
  await userEvent.upload(screen.getByLabelText('Walkthrough files'), file)
  await waitFor(() => expect(api.addGuide).toHaveBeenCalledWith('g', file))
})

test('a book opens at its chapter, turns past the end of one, and follows its own links', async () => {
  vi.mocked(api.fetchGuides).mockResolvedValue([
    { id: 3, title: 'Novel', kind: 'epub', size_bytes: 10, place: 0.2 },
  ])
  vi.mocked(api.fetchBook).mockResolvedValue({ chapters: ['One', 'Two'] })
  vi.mocked(api.fetchChapter).mockImplementation(async (_game, _id, chapter) =>
    chapter === 0
      ? [
          ['h1', null, ['First']],
          ['script', null, ['plain text only']],
          ['p', null, [['a', { to: 1, id: 'key' }, ['On to two']]]],
          ['img', { src: 'pics/a b.png', alt: 'Map' }, []],
        ]
      : [['p', { anchor: 'key' }, ['Second']]],
  )
  show()
  await userEvent.click(await screen.findByRole('button', { name: /Novel/ }))
  await screen.findByRole('heading', { name: 'First' })
  expect(document.querySelector('script')).toBeNull()
  expect(screen.getByRole('img', { name: 'Map' })).toHaveAttribute(
    'src',
    '/api/games/g/guides/3/picture?name=pics%2Fa%20b.png',
  )
  await userEvent.click(screen.getByRole('button', { name: 'On to two' }))
  await screen.findByText('Second')
  await userEvent.click(screen.getByRole('button', { name: 'Back a page' }))
  await screen.findByRole('heading', { name: 'First' })
  await userEvent.click(screen.getByRole('button', { name: 'Next page' }))
  await screen.findByText('Second')
  expect(screen.getByLabelText('Chapter')).toHaveValue('1')
  await userEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(api.saveGuidePlace).toHaveBeenLastCalledWith('g', 3, 1)
})

test('a comic turns page by page, and bookmarks are kept and followed', async () => {
  vi.mocked(api.fetchGuides).mockResolvedValue([
    { id: 4, title: 'Manual', kind: 'comic', size_bytes: 10, place: 2 },
  ])
  vi.mocked(api.fetchBook).mockResolvedValue({ pages: ['1.png', '2.png', '3.png'] })
  show()
  await userEvent.click(await screen.findByRole('button', { name: /Manual/ }))
  await screen.findByText('Page 2 of 3')
  await userEvent.type(screen.getByLabelText('Name of the bookmark'), 'Moves{Enter}')
  expect(api.saveGuideBookmarks).toHaveBeenLastCalledWith('g', 4, [{ place: 2, label: 'Moves' }])
  screen.getByRole('img', { name: /Page 2/ }).parentElement?.focus()
  await userEvent.keyboard('{ArrowRight}{ArrowRight}')
  expect(screen.getByText('Page 3 of 3')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Moves (page 2)' }))
  expect(screen.getByText('Page 2 of 3')).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Remove bookmark Moves (page 2)' }))
  expect(api.saveGuideBookmarks).toHaveBeenLastCalledWith('g', 4, [])
})
