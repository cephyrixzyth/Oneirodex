import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { LanguagePicker } from '../LanguagePicker'
import { MyDataLinks } from './AccountPanels'

test('offers JSON and CSV downloads of your data', () => {
  render(<MyDataLinks />)
  expect(screen.getByRole('link', { name: 'Download JSON' }).getAttribute('href')).toBe(
    '/api/me/export.json',
  )
  expect(
    screen.getByRole('link', { name: 'Download CSV (one row per game)' }).getAttribute('href'),
  ).toBe('/api/me/export.csv')
})

test('language picker saves the choice and reloads', async () => {
  const calls: Array<[string, RequestInit | undefined]> = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([url, init])
      return { ok: true, json: async () => ({ locale: 'es', supported: [] }) }
    }),
  )
  const reload = vi.fn()
  render(<LanguagePicker reload={reload} />)
  const select = screen.getByLabelText('Language') as HTMLSelectElement
  await waitFor(() => expect(select.value).toBe('es'))
  fireEvent.change(select, { target: { value: 'de' } })
  await waitFor(() => expect(reload).toHaveBeenCalled())
  expect(calls[1][0]).toBe('/api/locale')
  expect(JSON.parse(String(calls[1][1]?.body))).toEqual({ locale: 'de-DE' })
  vi.unstubAllGlobals()
})
