import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * The installed-app worker decides what it may serve from cache forever.
 * Getting that wrong for the SPA entry bundles broke every lazily loaded page
 * after an upgrade (the old entry asked for route chunks the upgrade deleted),
 * so the rule is executed here against real URLs, not grepped for.
 */
const source = readFileSync(resolve(__dirname, '../../../oneirodex/static/app-sw.js'), 'utf8')

function loadRule(): (url: URL) => boolean {
  const start = source.indexOf('const CACHEABLE_PREFIXES')
  const end = source.indexOf("self.addEventListener('install'")
  expect(start).toBeGreaterThan(-1)
  expect(end).toBeGreaterThan(start)
  return new Function(`${source.slice(start, end)}; return isCacheableAsset;`)() as (
    url: URL,
  ) => boolean
}

const cacheable = loadRule()
const at = (path: string) => cacheable(new URL(path, 'https://library.example'))

describe('service worker cache rule', () => {
  it.each([
    '/static/dist/member-app/member-app.js',
    '/static/dist/admin-app/admin-app.js',
    '/static/dist/admin-app/admin-app.css',
    '/static/dist/ops-glance/ops-glance.js',
    '/static/dist/member-app/member-app.css',
  ])('never pins the stable-named entry %s', (path) => {
    expect(at(path)).toBe(false)
  })

  it.each([
    '/static/dist/member-app/chunks/WishlistPage-B3kq9_xA.js',
    '/static/dist/member-app/chunks/react-vendor-DzF1x-4c.js',
    '/static/dist/member-app/chunks/HelpPage-a1b2c3d4.css',
    '/static/dist/member-app/assets/cover-Qw3rTy12.png',
    '/static/dist/admin-app/assets/index-AbCdEf12.js',
  ])('caches the content-hashed file %s', (path) => {
    expect(at(path)).toBe(true)
  })

  it('caches an entry only when its URL carries a version', () => {
    expect(at('/static/dist/member-app/member-app.css?v=123')).toBe(true)
  })

  it('keeps member data and unversioned vendor files out', () => {
    expect(at('/api/library')).toBe(false)
    expect(at('/static/library/images/cover.png?v=1')).toBe(false)
    expect(at('/static/vendor/emulatorjs/data/loader.js')).toBe(false)
  })

  it('moved to a new cache name so installs drop the stale entries on activate', () => {
    expect(source).toMatch(/const VERSION = 'v4'/)
  })
})

describe('service worker alerts', () => {
  const start = source.indexOf('function alertTarget')
  const target = new Function(
    'self',
    `${source.slice(start, source.indexOf("self.addEventListener('notificationclick'"))}; return alertTarget;`,
  )({ location: { origin: 'https://library.example' } }) as (link?: string) => string

  it('opens pages of this server only', () => {
    expect(target('/game-nights/4')).toBe('https://library.example/game-nights/4')
    expect(target()).toBe('https://library.example/notifications')
    expect(target('https://elsewhere.example/x')).toBe('https://library.example/notifications')
    expect(target('//elsewhere.example/x')).toBe('https://library.example/notifications')
    expect(target('javascript:alert(1)')).toBe('https://library.example/notifications')
  })
})
