import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'

function zIndex(file: string, selector: string): number {
  const css = readFileSync(resolve(process.cwd(), file), 'utf8')
  const block = css.slice(css.indexOf(`${selector} {`))
  const match = block.slice(0, block.indexOf('}')).match(/z-index:\s*(\d+)/)
  return Number(match?.[1] ?? Number.NaN)
}

test('the folder picker opens above the scan drawer that launches it', () => {
  const picker = zIndex('src/components/ServerFolderBrowser.css', '.od-library-browser__backdrop')
  const drawer = zIndex('src/components/libraries/ScanDrawer.css', '.od-scan-drawer')
  expect(picker).toBeGreaterThan(drawer)
})
