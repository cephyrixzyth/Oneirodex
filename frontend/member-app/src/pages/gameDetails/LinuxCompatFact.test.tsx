import { render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { LinuxCompatFact } from './LinuxCompatFact'

afterEach(() => {
  vi.restoreAllMocks()
})

function json(body: unknown) {
  return new Response(JSON.stringify({ ok: true, ...(body as object) }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

test('shows ProtonDB tier and Deck status with their sources', async () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    json({
      linux_compat: {
        app_id: '620',
        protondb: {
          tier: 'gold',
          reports: 120,
          trending: 'platinum',
          url: 'https://www.protondb.com/app/620',
        },
        deck: { status: 'verified', url: 'https://store.steampowered.com/app/620' },
      },
    }),
  )
  render(
    <dl>
      <LinuxCompatFact gameUuid="g1" steamAppId={620} />
    </dl>,
  )
  expect(await screen.findByText('Gold')).toBeInTheDocument()
  expect(screen.getByText('Deck Verified')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: /ProtonDB, 120 reports, trending Platinum/ })).toHaveAttribute(
    'href',
    'https://www.protondb.com/app/620',
  )
  expect(String(fetchMock.mock.calls[0][0])).toContain('/api/games/g1/linux_compat')
})

test('asks nothing for games without a Steam App ID', () => {
  const fetchMock = vi.spyOn(globalThis, 'fetch')
  const { container } = render(
    <dl>
      <LinuxCompatFact gameUuid="g2" steamAppId={null} />
    </dl>,
  )
  expect(fetchMock).not.toHaveBeenCalled()
  expect(container.querySelector('dt')).toBeNull()
})

test('renders nothing when neither source knows the game', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ linux_compat: null }))
  const { container } = render(
    <dl>
      <LinuxCompatFact gameUuid="g3" steamAppId="12" />
    </dl>,
  )
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(container.querySelector('dt')).toBeNull()
})
