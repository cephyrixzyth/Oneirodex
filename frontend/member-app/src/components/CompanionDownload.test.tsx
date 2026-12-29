import { fireEvent, render, screen } from '@testing-library/react'
import { ShellConfigProvider } from '@oneirodex/ui'
import { expect, test } from 'vitest'
import { CompanionDownload, companionReleaseBase, detectPlatform } from './CompanionDownload'

test('links installers from the release that matches the server version', () => {
  render(
    <ShellConfigProvider
      value={{ sourceUrl: 'https://github.com/example/oneirodex', appVersion: '1.6.9' } as any}
    >
      <CompanionDownload />
    </ShellConfigProvider>,
  )
  const base = 'https://github.com/example/oneirodex/releases/download/v1.6.9'
  expect(screen.getByRole('link', { name: 'Installer (.exe)' })).toHaveAttribute(
    'href',
    `${base}/Oneirodex_1.6.9_x64-setup.exe`,
  )
  expect(screen.getByRole('link', { name: 'See the release page' })).toHaveAttribute(
    'href',
    'https://github.com/example/oneirodex/releases/tag/v1.6.9',
  )
  expect(screen.getByRole('link', { name: 'AppImage' })).toHaveAttribute(
    'href',
    `${base}/Oneirodex_1.6.9_amd64.AppImage`,
  )
  expect(screen.getByText(/Version 1.6.9 matches this server/)).toBeInTheDocument()
})

test('switches to the thin client installers from the same release', () => {
  render(
    <ShellConfigProvider
      value={{ sourceUrl: 'https://github.com/example/oneirodex', appVersion: '1.6.9' } as any}
    >
      <CompanionDownload />
    </ShellConfigProvider>,
  )
  const full = screen.getByRole('button', { name: 'Full companion' })
  const thin = screen.getByRole('button', { name: 'Thin client' })
  expect(full).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(thin)
  expect(thin).toHaveAttribute('aria-pressed', 'true')
  expect(full).toHaveAttribute('aria-pressed', 'false')
  const base = 'https://github.com/example/oneirodex/releases/download/v1.6.9'
  expect(screen.getByRole('link', { name: 'Installer (.exe)' })).toHaveAttribute(
    'href',
    `${base}/OneirodexThin_1.6.9_x64-setup.exe`,
  )
  expect(screen.getByRole('link', { name: 'See the release page' })).toHaveAttribute(
    'href',
    'https://github.com/example/oneirodex/releases/tag/v1.6.9',
  )
  expect(screen.getByRole('link', { name: 'AppImage' })).toHaveAttribute(
    'href',
    `${base}/OneirodexThin_1.6.9_amd64.AppImage`,
  )
  expect(screen.getByRole('link', { name: 'Debian package (.deb)' })).toHaveAttribute(
    'href',
    `${base}/OneirodexThin_1.6.9_amd64.deb`,
  )
  expect(screen.getByText(/never downloads or installs games/)).toBeInTheDocument()
  expect(screen.getByText('Thin client', { selector: 'strong' })).toBeInTheDocument()
})

test('falls back to guidance when the source is not a GitHub repository', () => {
  render(
    <ShellConfigProvider
      value={{ sourceUrl: 'https://git.example/fork', appVersion: '1.6.9' } as any}
    >
      <CompanionDownload />
    </ShellConfigProvider>,
  )
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
  expect(screen.getByText(/Ask your server admin/)).toBeInTheDocument()
})

test('release base rejects odd versions and non-GitHub hosts', () => {
  expect(companionReleaseBase('https://github.com/a/b.git', 'v2.0.1')).toBe(
    'https://github.com/a/b/releases/download/v2.0.1',
  )
  expect(companionReleaseBase('https://github.com/a/b', '')).toBeNull()
  expect(companionReleaseBase('http://github.com/a/b', '1.0.0')).toBeNull()
  expect(companionReleaseBase('https://github.com/a', '1.0.0')).toBeNull()
})

test('detects the visitor platform', () => {
  expect(detectPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows')
  expect(detectPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe('mac')
  expect(detectPlatform('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux')
  expect(detectPlatform('Mozilla/5.0 (Linux; Android 14)')).toBeNull()
})
