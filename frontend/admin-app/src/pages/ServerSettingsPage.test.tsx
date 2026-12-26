import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { ServerSettingsPage } from './ServerSettingsPage'
import {
  ServerSettingsPanel,
  SERVER_SETTING_GROUPS,
  SERVER_SETTING_HOMES,
} from '../components/ServerSettingsPanel'
import { findHubLink } from '../components/navConfig'
import { getJson, putJson } from '../api/adminApi'
vi.mock('../api/adminApi', () => ({ getJson: vi.fn(), putJson: vi.fn() }))
afterEach(() => vi.resetAllMocks())
const fields = SERVER_SETTING_GROUPS.flatMap((group) => group.fields)
const ALL = SERVER_SETTING_GROUPS.map((group) => group.id)
const settings = Object.fromEntries(
  fields.map((field) => [
    field.key,
    field.type === 'number'
      ? field.key === 'turboDownloadBatchSize'
        ? 100
        : 2
      : field.type === 'url'
        ? 'http://127.0.0.1'
        : field.type
          ? field.key === 'localMetadataFilename'
            ? 'oneirodex.json'
            : 'extras'
          : false,
  ]),
)
const state = {
  settings,
  bounds: {
    scanThreadCount: { min: 1, max: 4, step: 1 },
    turboDownloadThreads: { min: 1, max: 20, step: 1 },
    turboDownloadBatchSize: { min: 10, max: 1000, step: 1 },
    hltbRateLimitDelay: { min: 0.5, max: 10, step: 'any' },
  },
  text_limits: {
    siteUrl: 255,
    railLogoUrl: 2048,
    updateFolderName: 100,
    extrasFolderName: 100,
    localMetadataFilename: 50,
  },
}

test('server controls have named labels and backend bounds', async () => {
  expect(fields).toHaveLength(29)
  vi.mocked(getJson).mockResolvedValue(state)
  render(<ServerSettingsPanel groups={ALL} title="Server settings" />)
  await screen.findByLabelText('Updates folder name')
  for (const field of fields) expect(screen.getByLabelText(field.label)).toBeInTheDocument()
  expect(screen.getAllByRole('checkbox')).toHaveLength(20)
  expect(screen.getByLabelText('Image download threads')).toHaveAttribute('max', '20')
  expect(screen.getByLabelText('Image download batch size')).toHaveAttribute('max', '1000')
  expect(putJson).not.toHaveBeenCalled()
  expect(screen.getAllByRole('button', { name: 'Save settings' })[0]).toBeDisabled()
})

test('resetting the rail logo stages the Discovery URL and saves only that field', async () => {
  const custom = { ...state, settings: { ...settings, railLogoUrl: '/library' } }
  vi.mocked(getJson).mockResolvedValue(custom)
  vi.mocked(putJson).mockResolvedValue({
    ...state,
    settings: { ...settings, railLogoUrl: '/discover' },
  })
  render(<ServerSettingsPanel groups={['interface']} />)
  const destination = await screen.findByLabelText('Rail logo destination')
  expect(destination).toHaveValue('/library')
  fireEvent.click(screen.getByRole('button', { name: 'Reset to Discovery' }))
  expect(destination).toHaveValue('/discover')
  expect(putJson).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Save settings' }))
  await screen.findByText('Interface saved.')
  expect(putJson).toHaveBeenCalledWith('/api/admin/server-settings', { railLogoUrl: '/discover' })
})

test('save sends only changed fields and accepts new public state', async () => {
  vi.mocked(getJson).mockResolvedValue(state)
  vi.mocked(putJson).mockResolvedValue({
    ...state,
    settings: { ...settings, updateFolderName: 'patches' },
  })
  render(<ServerSettingsPanel groups={ALL} title="Server settings" />)
  const input = await screen.findByLabelText('Updates folder name')
  fireEvent.change(input, { target: { value: 'patches' } })
  fireEvent.click(screen.getAllByRole('button', { name: 'Save settings' })[0])
  expect(await screen.findByText('Server settings saved.')).toBeInTheDocument()
  expect(putJson).toHaveBeenCalledWith('/api/admin/server-settings', {
    updateFolderName: 'patches',
  })
  expect(screen.getByLabelText('Enable delete game on disk')).not.toBeChecked()
  expect(screen.getAllByRole('button', { name: 'Save settings' })[0]).toBeDisabled()
})

test('Retry restores load; failed save retains draft and numeric type', async () => {
  vi.mocked(getJson)
    .mockRejectedValueOnce(new Error('Settings unavailable'))
    .mockResolvedValueOnce(state)
  vi.mocked(putJson).mockRejectedValue(new Error('Save unavailable'))
  render(<ServerSettingsPanel groups={ALL} title="Server settings" />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Settings unavailable')
  fireEvent.click(screen.getByRole('button', { name: 'Retry loading Server settings' }))
  const threads = await screen.findByLabelText('Game scan threads')
  fireEvent.change(threads, { target: { value: '3' } })
  fireEvent.click(screen.getAllByRole('button', { name: 'Save settings' })[0])
  expect(await screen.findByRole('alert')).toHaveTextContent('Save unavailable')
  expect(threads).toHaveValue(3)
  expect(putJson).toHaveBeenCalledWith('/api/admin/server-settings', { scanThreadCount: 3 })
})

test('pending save guards every field and repeated submit', async () => {
  vi.mocked(getJson).mockResolvedValue(state)
  let finish!: (value: any) => void
  vi.mocked(putJson).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  render(<ServerSettingsPanel groups={ALL} title="Server settings" />)
  const input = await screen.findByLabelText('Updates folder name')
  fireEvent.change(input, { target: { value: 'patches' } })
  fireEvent.submit(input.closest('form')!)
  fireEvent.submit(input.closest('form')!)
  expect(putJson).toHaveBeenCalledTimes(1)
  expect(screen.getByLabelText('Write metadata file on manual ID')).toBeDisabled()
  finish({ ...state, settings: { ...settings, updateFolderName: 'patches' } })
  await waitFor(() => expect(input).toBeEnabled())
})

test('every group of the old form has one home, and that home is a rail page', () => {
  for (const group of SERVER_SETTING_GROUPS) {
    const home = SERVER_SETTING_HOMES[group.id]
    expect(home, group.id).toBeTruthy()
    expect(findHubLink(home), group.id).not.toBeNull()
  }
})

test('System › Server keeps only the server switches', async () => {
  vi.mocked(getJson).mockResolvedValue(state)
  render(
    <MemoryRouter>
      <ServerSettingsPage />
    </MemoryRouter>,
  )
  expect(await screen.findByLabelText('Site URL')).toBeInTheDocument()
  const form = screen.getByLabelText('Site URL').closest('form')!
  expect(within(form).getAllByRole('checkbox')).toHaveLength(2)
  expect(screen.queryByLabelText('Updates folder name')).toBeNull()
})
