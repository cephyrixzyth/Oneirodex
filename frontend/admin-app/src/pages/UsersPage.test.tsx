import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'

import { UsersPage } from './UsersPage'

// It loads its own rules and has its own test.
vi.mock('../components/RequestRulesPanel', () => ({ RequestRulesPanel: () => null }))
vi.mock('../utils/toast', () => ({
  showToast: vi.fn(),
}))

const ADA = {
  id: 1,
  name: 'Ada',
  email: 'ada@example.com',
  has_email: true,
  role: 'admin',
  state: true,
  is_email_verified: true,
}

function mockFetch(users = [ADA], putOk = true) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init = {}) => {
      if (String(url).includes('/admin/api/users') && !String(url).includes('/admin/api/user/')) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),

          text: async function () {
            return JSON.stringify(await this.json())
          },
          json: async () => ({ users }),
        }
      }
      if (String(url).includes('/admin/api/user/') && init.method === 'PUT') {
        return {
          ok: putOk,
          status: putOk ? 200 : 400,
          headers: new Headers({ 'content-type': 'application/json' }),

          text: async function () {
            return JSON.stringify(await this.json())
          },
          json: async () =>
            putOk ? { ok: true, error: null } : { ok: false, error: 'Cannot modify your own role' },
        }
      }
      if (String(url).includes('/admin/api/user/') && !init.method) {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          text: async function () {
            return JSON.stringify(await this.json())
          },
          json: async () => ({ role: 'child', max_age: 12, hide_unrated: false }),
        }
      }
      throw new Error(`unexpected fetch ${url} ${init.method || 'GET'}`)
    }),
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
})

test('the roster is the editor — no classic-editor dest (W33-11)', async () => {
  mockFetch()
  render(<UsersPage />)
  expect(document.title).toBe('Users · Oneirodex Admin')
  expect(await screen.findByText('Ada')).toBeInTheDocument()
  expect(screen.queryByText(/classic/i)).toBeNull()
  expect(screen.getByRole('button', { name: 'Edit Ada account' })).toBeInTheDocument()
})

test('Edit saves role through the existing user API', async () => {
  mockFetch()
  const user = userEvent.setup()
  render(<UsersPage />)
  await screen.findByText('Ada')

  await user.click(screen.getByRole('button', { name: 'Edit Ada account' }))
  expect(screen.getByRole('heading', { name: 'Edit Ada' })).toBeInTheDocument()

  await user.selectOptions(screen.getByLabelText('Role'), 'librarian')
  await user.click(screen.getByRole('button', { name: 'Save' }))

  expect(fetch).toHaveBeenCalledWith(
    '/admin/api/user/1',
    expect.objectContaining({
      method: 'PUT',
      body: expect.stringMatching(/"role":"librarian"/),
    }),
  )
})

test('child accounts get an age limit from game age ratings', async () => {
  mockFetch([{ ...ADA, id: 2, name: 'Kid', role: 'child' }])
  const user = userEvent.setup()
  render(<UsersPage />)
  await screen.findByText('Kid')

  await user.click(screen.getByRole('button', { name: 'Edit Kid account' }))
  const limit = screen.getByLabelText('Age limit') as HTMLSelectElement
  await vi.waitFor(() => expect(limit.value).toBe('12'))
  await user.selectOptions(limit, '10')
  await user.click(screen.getByLabelText('Also hide games with no age rating'))
  await user.click(screen.getByRole('button', { name: 'Save' }))

  expect(fetch).toHaveBeenCalledWith(
    '/admin/api/user/2',
    expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({ role: 'child', max_age: 10, hide_unrated: true }),
    }),
  )
})

test('libraries, sign-in and password are only sent when changed', async () => {
  mockFetch([{ ...ADA, id: 2, name: 'Kid', role: 'child' }])
  const base = globalThis.fetch as any
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => {
      if (String(url).includes('/api/get_libraries')) {
        const rows = [
          { uuid: 'a', name: 'Kids games' },
          { uuid: 'b', name: 'Everything else' },
        ]
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          text: async () => JSON.stringify(rows),
          json: async () => rows,
        }
      }
      return base(url, init)
    }),
  )
  const user = userEvent.setup()
  render(<UsersPage />)
  await user.click(await screen.findByRole('button', { name: 'Edit Kid account' }))
  expect(await screen.findByText(/this child sees no games/)).toBeInTheDocument()

  await user.click(await screen.findByLabelText('Kids games'))
  await user.click(screen.getByLabelText('Can sign in'))
  await user.type(screen.getByLabelText('New password'), 'hunter2hunter2')
  await user.click(screen.getByRole('button', { name: 'Save' }))

  expect(fetch).toHaveBeenCalledWith(
    '/admin/api/user/2',
    expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({
        role: 'child',
        max_age: 12,
        hide_unrated: false,
        allowed_library_uuids: ['a'],
        state: false,
        password: 'hunter2hunter2',
      }),
    }),
  )
})

test('libraries cannot be changed when the current choice did not load', async () => {
  mockFetch([{ ...ADA, id: 2, name: 'Kid', role: 'child' }])
  const base = globalThis.fetch as any
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, init) => {
      if (String(url).endsWith('/admin/api/user/2') && !init?.method) throw new Error('offline')
      if (String(url).includes('/api/get_libraries')) {
        const rows = [{ uuid: 'a', name: 'Kids games' }]
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          text: async () => JSON.stringify(rows),
          json: async () => rows,
        }
      }
      return base(url, init)
    }),
  )
  const user = userEvent.setup()
  render(<UsersPage />)
  await user.click(await screen.findByRole('button', { name: 'Edit Kid account' }))

  expect(await screen.findByText(/current choice did not load/)).toBeInTheDocument()
  expect(await screen.findByLabelText('Kids games')).toBeDisabled()
})

test('failed save uses PageStatus', async () => {
  mockFetch([ADA], false)
  const user = userEvent.setup()
  render(<UsersPage />)
  await screen.findByText('Ada')

  await user.click(screen.getByRole('button', { name: 'Edit Ada account' }))
  await user.click(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('Cannot modify your own role')
})

test('the top bar does not repeat rail destinations (Invites, Support inbox, Invite quotas)', async () => {
  const slot = document.createElement('div')
  slot.id = 'od-admin-topbar-slot'
  document.body.appendChild(slot)
  mockFetch()
  try {
    render(<UsersPage />)
    await screen.findByText('Ada')
    // The rail's Users group already links these pages; the bar used to repeat them.
    expect(within(slot).queryAllByRole('link')).toEqual([])
    expect(screen.getByRole('button', { name: 'Create user' })).toBeInTheDocument()
  } finally {
    slot.remove()
  }
})
