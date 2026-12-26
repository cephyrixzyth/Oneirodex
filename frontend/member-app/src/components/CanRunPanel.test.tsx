import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { CanRunPanel, fitSentence } from './CanRunPanel'
import { fetchCanRun, savePcSpecs, type Fit, type FitVerdict } from '../api/pcFit'

vi.mock('../api/pcFit', () => ({ fetchCanRun: vi.fn(), savePcSpecs: vi.fn() }))

const fit = (verdict: FitVerdict): Fit => ({
  verdict,
  parts: [{ part: 'memory', needs: '8 GB RAM', have: '16 GB', verdict }],
})
const none = { cpu: null, gpu: null, ram_gb: null, free_gb: null }

test.each<[FitVerdict | null, FitVerdict | null, RegExp]>([
  ['ok', 'ok', /^Yes, comfortably/],
  ['ok', 'close', /^Yes: well above/],
  ['ok', 'below', /^Yes, on lower/],
  ['ok', null, /^Yes, on lower/],
  ['close', 'below', /^Maybe/],
  ['below', 'below', /^Probably not/],
  ['unknown', 'below', /^Can’t tell/],
  [null, 'below', /^Maybe/],
])('%s minimum and %s recommended', (minimum, recommended, words) => {
  expect(
    fitSentence({
      minimum: minimum && fit(minimum),
      recommended: recommended && fit(recommended),
    }),
  ).toMatch(words)
})

test('asks for the PC once, then compares', async () => {
  vi.mocked(fetchCanRun).mockResolvedValue({
    specs: none,
    known: { cpu: false, gpu: false },
    minimum: fit('unknown'),
    recommended: null,
  })
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CanRunPanel gameUuid="g" />
    </QueryClientProvider>,
  )
  await userEvent.type(await screen.findByLabelText('Memory (GB)'), '16')
  vi.mocked(fetchCanRun).mockResolvedValue({
    specs: { ...none, cpu: 'Abacus', ram_gb: 16 },
    known: { cpu: false, gpu: false },
    minimum: fit('ok'),
    recommended: null,
  })
  await userEvent.click(screen.getByRole('button', { name: 'Save my PC' }))
  expect(savePcSpecs).toHaveBeenCalledWith({ cpu: '', gpu: '', ram_gb: '16', free_gb: '' })
  expect(await screen.findByText(/^Yes, on lower settings/)).toBeInTheDocument()
  await waitFor(() => expect(screen.getByText(/recognise your processor/)).toBeInTheDocument())
})
