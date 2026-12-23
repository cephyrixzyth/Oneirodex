import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ChatPanel } from './ChatPanel'
import { stubFetch } from '../testJsonResponse'

function jsonOk(body: any, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }
}

function baseFetch({
  messages,
  attachStatus = 404,
  channels = [{ id: 1, name: 'household', kind: 'channel', slug: 'household' }],
}: { messages?: any[]; attachStatus?: number; channels?: any[] } = {}) {
  const msgPayload = messages || [
    {
      id: 10,
      body: 'Hello household',
      user: 'Alex',
      created_at: '2026-07-27T12:00:00Z',
      reactions: {},
      mine: [],
    },
  ]
  return async (input: any, init: any) => {
    const url = String(input)
    const method = (init?.method || 'GET').toUpperCase()
    if (url.includes('/api/chat/emoji')) {
      return jsonOk({ fixed: ['👍', '❤️', '😂'], custom: [] })
    }
    if (/\/api\/chat\/channels\/\d+\/attachments/.test(url)) {
      if (method === 'OPTIONS') return { ok: false, status: attachStatus, json: async () => ({}) }
      return {
        ok: attachStatus >= 200 && attachStatus < 300,
        status: attachStatus,
        json: async () =>
          attachStatus === 404
            ? { error: 'Not found' }
            : {
                attachment: {
                  id: 99,
                  url: '/media/chat/shot.png',
                  filename: 'shot.png',
                  content_type: 'image/png',
                },
              },
      }
    }
    if (/\/api\/chat\/channels\/\d+\/messages/.test(url)) {
      return jsonOk({ messages: msgPayload })
    }
    if (url.includes('/api/chat/channels') && !url.includes('/messages')) {
      return jsonOk({ channels })
    }
    if (url.includes('/api/rtc/status')) {
      return jsonOk({ enabled: true })
    }
    if (url.includes('/api/rtc/token')) {
      return jsonOk({ room: 'household:lobby', url: 'wss://livekit.example' })
    }
    return jsonOk({})
  }
}

beforeEach(() => {
  try {
    localStorage?.clear?.()
  } catch {
    // ignore
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

test('composer shows attach button and soft-disables when an upload 404s', async () => {
  const user = userEvent.setup()
  stubFetch(baseFetch({ attachStatus: 404 }))
  const { container } = render(<ChatPanel />)

  expect(await screen.findByRole('button', { name: /household/i })).toBeInTheDocument()
  const attach = await screen.findByRole('button', { name: /attach file/i })
  // No probe request: the control is offered until an upload says otherwise.
  expect(attach).toBeEnabled()

  const input = container.querySelector('input[type="file"]') as HTMLInputElement
  await user.upload(input, new File(['x'], 'shot.png', { type: 'image/png' }))

  await waitFor(() => {
    expect(attach).toBeDisabled()
  })
  expect((await screen.findAllByText(/file attach isn’t available yet/i)).length).toBeGreaterThan(0)
})

test('renders image attachment thumb and file download link', async () => {
  stubFetch(
    baseFetch({
      attachStatus: 404,
      messages: [
        {
          id: 11,
          body: 'See this',
          user: 'Alex',
          created_at: '2026-07-27T12:00:00Z',
          reactions: {},
          mine: [],
          attachments: [
            {
              id: 1,
              url: '/media/chat/cover.png',
              filename: 'cover.png',
              content_type: 'image/png',
            },
            {
              id: 2,
              url: '/media/chat/notes.txt',
              filename: 'notes.txt',
              content_type: 'text/plain',
            },
          ],
        },
      ],
    }),
  )
  render(<ChatPanel />)

  expect(await screen.findByText('See this')).toBeInTheDocument()
  const attachments = screen.getByRole('list', { name: /attachments/i })
  expect(within(attachments).getByAltText(/cover\.png/i)).toBeInTheDocument()
  expect(within(attachments).getByRole('link', { name: /open image/i })).toHaveAttribute(
    'href',
    '/media/chat/cover.png',
  )
  expect(within(attachments).getByRole('link', { name: /notes\.txt/i })).toHaveAttribute(
    'href',
    '/media/chat/notes.txt',
  )
})

test('room header hides Voice and Screenshare until a voice client ships', async () => {
  stubFetch(baseFetch({ attachStatus: 404 }))
  const { container } = render(<ChatPanel />)

  expect(await screen.findByPlaceholderText(/message household/i)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^voice$/i })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^screenshare$/i })).not.toBeInTheDocument()
  expect(container.textContent).not.toMatch(/discord/i)
})

test('emoji picker inserts into composer', async () => {
  const user = userEvent.setup()
  stubFetch(baseFetch({ attachStatus: 404 }))
  render(<ChatPanel />)

  expect(await screen.findByPlaceholderText(/message household/i)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /insert emoji/i }))
  const picker = await screen.findByRole('listbox', { name: /emoji/i })
  await user.click(within(picker).getByRole('option', { name: '👍' }))
  expect(screen.getByPlaceholderText(/message household/i)).toHaveValue('👍')
})
