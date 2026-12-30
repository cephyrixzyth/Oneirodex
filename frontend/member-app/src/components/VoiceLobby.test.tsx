import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { stubFetch } from '../testJsonResponse'
import { voiceCall } from '../voice/voiceCall'
import { VoiceBar } from './VoiceBar'
import { VoiceLobby } from './VoiceLobby'

let door: any
let join: any
const posted: string[] = []
const seat = (id: number, name: string, more = {}) => ({
  id,
  user: id,
  name,
  talks: true,
  muted: false,
  may_share: true,
  sharing: false,
  may_watch: true,
  ...more,
})

beforeEach(() => {
  door = { enabled: true, room: 'household:lobby', people: ['Bo'] }
  join = { ok: true, json: async () => ({ room: 'household:lobby', seat: 1, ice: [] }) }
  posted.length = 0
  stubFetch(async (input: any) => {
    const url = String(input)
    if (url.includes('/api/voice?')) return { ok: true, json: async () => door }
    posted.push(url)
    if (url.includes('/join')) return join
    if (url.includes('/beat'))
      return { ok: true, json: async () => ({ seats: [seat(1, 'Ada')], notes: [] }) }
    return { ok: true, json: async () => ({}) }
  })
})
afterEach(async () => {
  await act(() => voiceCall.leave())
  vi.unstubAllGlobals()
})

test('says so when voice is off, and is no part of a compact place', async () => {
  door = { enabled: false, room: null, people: [] }
  const { unmount } = render(<VoiceLobby />)
  expect(await screen.findByText(/voice is turned off on this server/i)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /join voice/i })).not.toBeInTheDocument()
  unmount()
  const { container } = render(<VoiceLobby compact />)
  await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalledTimes(2))
  expect(container).toBeEmptyDOMElement()
})

test('shows who is in, joins, and the bar leaves again', async () => {
  const user = userEvent.setup()
  render(
    <>
      <VoiceLobby />
      <VoiceBar />
    </>,
  )
  expect(await screen.findByText('In here now: Bo.')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Voice' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Join voice' }))
  expect(await screen.findByText('Ada (you)')).toBeInTheDocument()
  // There is no microphone here: still in, and told how to talk.
  expect(await screen.findByRole('status')).toHaveTextContent(/you can still listen/i)
  await user.click(screen.getByRole('button', { name: 'Leave' }))
  expect(await screen.findByRole('button', { name: 'Join voice' })).toBeInTheDocument()
  expect(posted.at(-1)).toContain('/api/voice/leave')
})

test('a full room says why', async () => {
  join = { ok: false, status: 400, json: async () => ({ error: 'This voice room is full' }) }
  const user = userEvent.setup()
  render(<VoiceLobby />)
  await user.click(await screen.findByRole('button', { name: 'Join voice' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('This voice room is full')
})
