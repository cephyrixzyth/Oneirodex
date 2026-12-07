import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../App'
import { QualityProfilesPage } from './QualityProfilesPage'

const SAMPLE_STORE = {
  version: 2,
  active_id: 'p1',
  profiles: [
    {
      id: 'p1',
      name: 'Default',
      preferred_groups: ['GOG'],
      preferred_patterns: ['repack'],
      blocked_groups: [],
      excluded_terms: ['CAM'],
      min_size_mb: null,
      max_size_mb: null,
      prefer_repack: true,
    },
    {
      id: 'p2',
      name: 'Strict',
      preferred_groups: [],
      preferred_patterns: [],
      blocked_groups: ['scene'],
      excluded_terms: [],
      min_size_mb: 100,
      max_size_mb: null,
      prefer_repack: true,
    },
  ],
}

function mockFetch(handlers: any) {
  return vi.fn(async (url, init) => {
    const method = (init?.method || 'GET').toUpperCase()
    const key = `${method} ${String(url)}`
    for (const [match, fn] of handlers) {
      if (key.includes(match) || String(url).includes(match)) {
        const result = await fn(url, init, method)
        if (result) return result
      }
    }
    throw new Error(`unexpected fetch ${method} ${url}`)
  })
}

function jsonOk(body: any, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),

    text: async function () {
      return JSON.stringify(await this.json())
    },
    json: async () => body,
  }
}

test('new quality profiles use an in-app form and restore focus on cancel', async () => {
  const user = userEvent.setup()
  const originalFetch = globalThis.fetch
  globalThis.fetch = mockFetch([['/api/quality-profiles', () => jsonOk(SAMPLE_STORE)]])
  try {
    render(<QualityProfilesPage />)
    await screen.findByRole('option', { name: 'Default (active)' })
    const launch = screen.getByRole('button', { name: 'New', exact: true })
    await user.click(launch)
    expect(screen.getByRole('dialog', { name: 'New quality profile' })).toBeInTheDocument()
    const name = screen.getByRole('textbox', { name: 'Profile name' })
    expect(name).toHaveFocus()
    await user.clear(name)
    expect(screen.getByRole('button', { name: 'Create profile' })).toBeDisabled()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(launch).toHaveFocus()
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('QualityProfilesPage lists profiles and sets active', async () => {
  const user = userEvent.setup()
  const originalFetch = globalThis.fetch
  let store = structuredClone(SAMPLE_STORE)
  globalThis.fetch = mockFetch([
    [
      '/api/quality-profiles/active',
      async (_url: any, init: any, method: any) => {
        if (method !== 'PUT') return null
        const body = init?.body ? JSON.parse(init.body) : {}
        store = { ...store, active_id: body.id }
        return jsonOk({ ...store })
      },
    ],
    [
      '/api/quality-profiles',
      async (_url: any, _init: any, method: any) => {
        if (method === 'GET') return jsonOk(store)
        return null
      },
    ],
  ])

  try {
    render(<QualityProfilesPage />)
    expect(await screen.findByRole('heading', { name: 'Quality Profiles' })).toBeInTheDocument()
    const select = screen.getByRole('combobox', { name: 'Quality profiles' })
    expect(select).toHaveDisplayValue(/Default \(active\)/)
    expect(screen.getByDisplayValue('GOG')).toBeInTheDocument()

    await user.selectOptions(select, 'p2')
    expect(select).toHaveValue('p2')
    await user.click(screen.getByRole('button', { name: 'Set active' }))

    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith(
        '/api/quality-profiles/active',
        expect.objectContaining({ method: 'PUT' }),
      )
    })
    await waitFor(() => {
      expect(screen.getByText(/Active profile updated|Active: Strict/i)).toBeInTheDocument()
    })
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('QualityProfilesPage creates a profile', async () => {
  const user = userEvent.setup()
  const originalFetch = globalThis.fetch
  let store = structuredClone(SAMPLE_STORE)

  globalThis.fetch = mockFetch([
    [
      '/api/quality-profiles',
      async (_url: any, init: any, method: any) => {
        if (method === 'GET') return jsonOk(store)
        if (method === 'POST') {
          const body = init?.body ? JSON.parse(init.body) : {}
          const created = {
            id: 'p3',
            name: body.name || 'Profile',
            preferred_groups: [],
            preferred_patterns: [],
            blocked_groups: [],
            excluded_terms: [],
            min_size_mb: null,
            max_size_mb: null,
            prefer_repack: true,
          }
          store = { ...store, profiles: [...store.profiles, created] }
          return jsonOk(created, 201)
        }
        return null
      },
    ],
  ])

  try {
    render(<QualityProfilesPage />)
    expect(await screen.findByRole('combobox', { name: 'Quality profiles' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'New' }))
    const name = screen.getByRole('textbox', { name: 'Profile name' })
    await user.clear(name)
    await user.type(name, 'Household')
    await user.click(screen.getByRole('button', { name: 'Create profile' }))
    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledWith(
        '/api/quality-profiles',
        expect.objectContaining({ method: 'POST' }),
      )
    })
    await waitFor(() => {
      expect(screen.getByText(/Created Household/i)).toBeInTheDocument()
    })
    const select = screen.getByRole('combobox', { name: 'Quality profiles' })
    expect(select.querySelector('option[value="p3"]')).toBeTruthy()
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('App route /admin/quality_profiles mounts Quality Profiles UI', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = mockFetch([['/api/quality-profiles', async () => jsonOk(SAMPLE_STORE)]])
  try {
    render(
      <MemoryRouter initialEntries={['/admin/quality_profiles']}>
        <App />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: 'Quality Profiles' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Quality profiles' })).toBeInTheDocument()
  } finally {
    globalThis.fetch = originalFetch
  }
})
