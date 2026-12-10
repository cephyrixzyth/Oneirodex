// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'

import { promptForUninstall } from './uninstall-dialog.js'

afterEach(() => document.body.replaceChildren())

const button = (label: string) =>
  Array.from(document.querySelectorAll('button')).find((b) => b.textContent === label)

describe('promptForUninstall', () => {
  it('lists kept save folders and defaults to keeping them', async () => {
    const result = promptForUninstall('<b>Lantern</b>', ['Saves', 'config'])
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog.querySelector('h3')?.textContent).toBe('Uninstall <b>Lantern</b>?')
    expect(dialog.querySelector('b')).toBeNull()
    expect(Array.from(dialog.querySelectorAll('li code'), (c) => c.textContent)).toEqual([
      'Saves',
      'config',
    ])
    expect(document.activeElement?.textContent).toBe('Uninstall, keep saves')
    button('Uninstall, keep saves')!.click()
    await expect(result).resolves.toBe('keep')
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  })

  it('offers delete saves only when saves are known', async () => {
    const withSaves = promptForUninstall('Lantern', ['Saves'])
    button('Uninstall and delete saves')!.click()
    await expect(withSaves).resolves.toBe('delete')

    const without = promptForUninstall('Lantern', [])
    expect(button('Uninstall and delete saves')).toBeUndefined()
    expect(document.querySelector('[role="dialog"] p')?.textContent).toContain(
      'Documents and AppData',
    )
    button('Uninstall')!.click()
    await expect(without).resolves.toBe('keep')
  })

  it('Escape cancels', async () => {
    const result = promptForUninstall('Lantern', [])
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await expect(result).resolves.toBeNull()
  })
})
