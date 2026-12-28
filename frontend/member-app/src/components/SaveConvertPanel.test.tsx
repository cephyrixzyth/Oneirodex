import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { SaveConvertPanel } from './SaveConvertPanel'

const answer = {
  found: 'Nintendo 64 EEPROM file',
  forms: [
    { id: 'srm', label: 'RetroArch', filename: 'Alpha.srm', native: true, data: 'AAA=' },
    { id: 'eep', label: 'EEPROM file', filename: 'Alpha.eep', native: false, data: 'AQ==' },
  ],
}

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(answer)),
  )
})

it('offers every form of a chosen file and keeps one as the cloud save', async () => {
  const onChanged = vi.fn()
  render(<SaveConvertPanel gameUuid="g1" platform="N64" onChanged={onChanged} />)
  fireEvent.change(screen.getByLabelText('Or a file'), {
    target: { files: [new File(['x'], 'Alpha.eep')] },
  })
  const link = await screen.findByRole('link', { name: 'Download for EEPROM file' })
  expect(link).toHaveAttribute('download', 'Alpha.eep')
  expect(link).toHaveAttribute('href', 'data:application/octet-stream;base64,AQ==')
  expect(screen.getAllByRole('button', { name: /Use as my cloud save/ })).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: /Use as my cloud save/ }))
  await waitFor(() => expect(onChanged).toHaveBeenCalled())
  expect(String(vi.mocked(fetch).mock.calls.at(-1)?.[0])).toContain('name=Alpha.eep&use=srm')
})

it('says why a save cannot be read', async () => {
  vi.mocked(fetch).mockResolvedValue(
    new Response(
      JSON.stringify({ error: 'There is no battery save here yet.', error_code: 'not_found' }),
      { status: 404 },
    ),
  )
  render(<SaveConvertPanel gameUuid="g1" platform="GBA" />)
  fireEvent.click(screen.getByRole('button', { name: 'Convert my cloud save' }))
  expect(await screen.findByText(/no battery save here yet/)).toBeInTheDocument()
})

it('stays away from systems it cannot convert', () => {
  const { container } = render(<SaveConvertPanel gameUuid="g1" platform="PCWIN" />)
  expect(container).toBeEmptyDOMElement()
})
