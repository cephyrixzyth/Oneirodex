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
