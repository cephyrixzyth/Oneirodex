import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Route smoke test: every lazily loaded page in App.tsx must resolve to a real
 * component, and must sit inside <LazyPage> (a Suspense boundary). A lazy page
 * rendered bare suspends with no boundary on a direct load and shows the error
 * screen; that is how Discover's "See all" broke.
 */
const app = readFileSync(resolve(__dirname, 'App.tsx'), 'utf8')
// JSX comments sit between <LazyPage> and its page in places; they do not count.
const jsx = app.replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
// The pages in LAZY_ROUTES are rendered by one <Route>, as <Page />.
const listed = new Set(
  [...(app.match(/const LAZY_ROUTES[\s\S]*?\n\]/)?.[0] ?? '').matchAll(/\['[^']+', (\w+)\]/g)].map(
    ([, name]) => name,
  ),
)
const lazyDecl =
  /const (\w+) = lazy\(\(\) =>\s*import\('(\.\/pages\/\w+)'\)\.then\(\(m\) => \(\{ default: m\.(\w+) \}\)\),?\s*\)/g
const lazyPages = [...app.matchAll(lazyDecl)].map(([, name, module, exported]) => ({
  name,
  module,
  exported,
}))

describe('lazy member routes', () => {
  it('found the lazy page declarations', () => {
    expect(lazyPages.length).toBeGreaterThan(30)
    expect(lazyPages.map((p) => p.name)).toEqual(
      expect.arrayContaining(['WishlistPage', 'DiscoverRowPage', 'WelcomePage', 'HelpPage']),
    )
  })

  it.each(lazyPages)(
    '$name imports $module and exports $exported',
    async ({ module, exported }) => {
      const mod = (await import(/* @vite-ignore */ `${module}.tsx`)) as Record<string, unknown>
      expect(typeof mod[exported]).toBe('function')
    },
  )

  it('renders the listed pages inside <LazyPage>', () => {
    expect(listed.size).toBeGreaterThan(20)
    expect(jsx).toMatch(/LAZY_ROUTES\.map\([\s\S]*?<LazyPage>\s*<Page \/>\s*<\/LazyPage>/)
  })

  it.each(lazyPages)('$name only renders inside <LazyPage>', ({ name }) => {
    const uses = [...jsx.matchAll(new RegExp(`<${name}\\b`, 'g'))]
    expect(uses.length + Number(listed.has(name))).toBeGreaterThan(0)
    for (const use of uses) {
      const before = jsx.slice(Math.max(0, (use.index ?? 0) - 80), use.index)
      expect(before, `${name} is rendered outside <LazyPage>`).toMatch(/<LazyPage>\s*$/)
    }
  })
})
