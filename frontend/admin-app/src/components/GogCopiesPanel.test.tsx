import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { GogCopiesPanel } from './GogCopiesPanel'

const base = {
  enabled: true,
  folder: '/gog-copies',
  ready: true,
  connected: true,
  free_bytes: 5e9,
  copies: [
    {
      id: 7,
      product_id: '9',
      title: 'Beta',
      system: 'linux',
      language: 'en',
      status: 'done',
      error: null,
      version: '1.0',
      newer: '1.1',
      done_bytes: 2048,
      total_bytes: 2048,
      folder: 'Beta',
      files: 2,
      unchecked: 1,
    },
  ],
  titles: [{ product_id: '1', name: 'Alpha' }],
}
const offer = {
  title: 'Alpha',
  installers: [
    { system: 'windows', language: 'en', language_name: 'English', version: '1.0', size: 1024 },
  ],
  extras: 2,
  extras_size: 1024,
}
let body: object

beforeEach(() => {
  body = base
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => Response.json(String(url).includes('/offer/') ? offer : body)),
  )
})

it('keeps a copy of a picked title', async () => {
  render(<GogCopiesPanel />)
  expect(await screen.findByText(/1 of 2 checked against GOG · GOG has 1.1/)).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: '1' } })
  fireEvent.click(await screen.findByLabelText(/With the 2 extras/))
  fireEvent.click(screen.getByRole('button', { name: /Keep a copy/ }))
  await waitFor(() => {
    const post = vi.mocked(fetch).mock.calls.find((call) => call[1]?.method === 'POST')
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      product_id: '1',
      system: 'windows',
      language: 'en',
      extras: true,
    })
  })
})

it('says how to turn it on', async () => {
  body = { ...base, enabled: false, copies: [], titles: [] }
  render(<GogCopiesPanel />)
  expect(await screen.findByText('ENABLE_GOG_COPIES=true')).toBeInTheDocument()
  expect(screen.queryByLabelText('Title')).not.toBeInTheDocument()
})
