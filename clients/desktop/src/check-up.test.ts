// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
import { invoke } from '@tauri-apps/api/core'
import {
  clearLeftovers,
  describeCleared,
  describeFindings,
  explainFailedStart,
  explainLaunchError,
  formatBytes,
  leftoverName,
  listLeftovers,
  type Leftover,
} from './check-up.js'
import { showCheckResult, showCleanUp } from './check-up-dialog.js'
import { PORT_INSTALLS_STORAGE_KEY } from './ports.js'

const row = (kind: Leftover['kind'], name: string, bytes = 1024 ** 3): Leftover => ({
  path: `/files/${name}`,
  kind,
  name,
  bytes,
  days: 2,
})
const button = (label: string | RegExp) =>
  Array.from(document.querySelectorAll('button')).find((node) =>
    typeof label === 'string' ? node.textContent === label : label.test(node.textContent ?? ''),
  )

beforeEach(() => vi.mocked(invoke).mockReset())
afterEach(() => {
  document.body.replaceChildren()
  localStorage.clear()
})

describe('plain words', () => {
  it('names runtimes once and lists other missing files', () => {
    const found = [
      { code: 'missing_dll', detail: 'vcruntime140.dll' },
      { code: 'missing_dll', detail: 'msvcp140.dll' },
      { code: 'missing_dll', detail: 'd3dx9_43.dll' },
      { code: 'missing_dll', detail: 'engine.dll' },
    ]
    const lines = describeFindings(found)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toContain('Visual C++ 2015 to 2022, DirectX (June 2010).')
    expect(lines[0]).not.toContain('Install runtimes')
    expect(lines[1]).toContain('engine.dll')
    expect(describeFindings(found, true)[0]).toContain('Press Install runtimes')
  })

  it('has a sentence for every code the native side sends', () => {
    for (const code of [
      'folder_missing',
      'folder_closed',
      'folder_empty',
      'low_space',
      'no_program',
      'program_missing',
      'program_empty',
      'program_closed',
      'dos_program',
      'other_processor',
      'needs_proton',
      'other_system',
      'not_runnable',
      'missing_dll',
    ])
      expect(describeFindings([{ code, detail: 'x.dll' }]), code).toHaveLength(1)
    expect(describeFindings([{ code: 'something_new' }])).toEqual([])
  })

  it('explains the numbers the system answers with', () => {
    expect(explainLaunchError('The operation requires elevation. (os error 740)')).toContain(
      'administrator',
    )
    expect(explainLaunchError('No such file (os error 2)')).toBeNull()
  })
})

describe('after a failed start', () => {
  const install = { extractPath: '/installs/game', exePath: '/installs/game/Game.exe' }

  it('says the cause instead of the raw error', async () => {
    vi.mocked(invoke).mockResolvedValue([{ code: 'program_missing', detail: 'Game.exe' }])
    expect(await explainFailedStart('game', install, 'Executable not found')).toMatch(
      /^Game.exe is gone/,
    )
    expect(invoke).toHaveBeenCalledWith('check_install', { gameUuid: 'game', ...install })
  })

  it('keeps the raw error when nothing is found or the look fails', async () => {
    vi.mocked(invoke).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('no'))
    expect(await explainFailedStart('game', install, 'raw')).toBe('raw')
    expect(await explainFailedStart('game', install, 'raw')).toBe('raw')
    expect(await explainFailedStart('game', undefined, 'raw')).toBe('raw')
  })
})

describe('leftovers', () => {
  it('tells the native side about port folders', async () => {
    localStorage.setItem(
      PORT_INSTALLS_STORAGE_KEY,
      JSON.stringify({ game: { slug: 'ship', os: 'linux', extractPath: '/installs/game-port' } }),
    )
    vi.mocked(invoke).mockResolvedValue([])
    await listLeftovers()
    await clearLeftovers(['/a'])
    expect(vi.mocked(invoke).mock.calls).toEqual([
      ['list_leftovers', { inUse: ['/installs/game-port'] }],
      ['clear_leftovers', { inUse: ['/installs/game-port'], paths: ['/a'] }],
    ])
  })

  it('shows the game’s name and sizes', () => {
    const games = [{ uuid: 'abc', name: 'Lantern' }]
    expect(leftoverName(row('previous', 'abc-update-a'), games)).toBe('Lantern')
    expect(leftoverName(row('archive', 'abcd'), games)).toBe('abcd')
    expect(leftoverName(row('archive', '5a0a445f-e3a3-4ba0-a02f-1eff41038667'), games)).toBe(
      'Unknown game (5a0a445f)',
    )
    expect([10, 5 * 1024 ** 2, 1.5 * 1024 ** 3].map(formatBytes)).toEqual([
      '1 KB',
      '5 MB',
      '1.5 GB',
    ])
    expect(describeCleared({ removed: 1, bytes: 1024 ** 3, failed: ['b.zip'] })).toBe(
      'Removed 1 item, 1.0 GB free again. In use or locked: b.zip. Close the game and try again.',
    )
  })

  it('ticks only what cannot hold saves, and removes only what is ticked', async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce([
        row('stage', 'cut'),
        row('archive', 'old'),
        row('saves', '<b>kept</b>'),
        row('folder', 'unknown'),
        row('installer', 'big', 5 * 1024 ** 3),
      ])
      .mockResolvedValue([])
    const clear = vi.fn().mockResolvedValue({ removed: 2, bytes: 6 * 1024 ** 3, failed: [] })
    await showCleanUp({ games: [], list, clear })
    const boxes = Array.from(document.querySelectorAll('label'), (label) => [
      label.textContent?.trim(),
      label.querySelector('input')!.checked,
    ])
    expect(boxes).toEqual([
      ['cut · 1.0 GB', true],
      ['old · 1.0 GB', true],
      ['big · 5.0 GB', false],
      ['unknown · 1.0 GB', false],
      ['<b>kept</b> · 1.0 GB', false],
    ])
    const inputs = document.querySelectorAll('input')
    inputs[0]!.click()
    inputs[2]!.click()
    button('Remove 2 items (6.0 GB)')!.click()
    await vi.waitFor(() =>
      expect(document.querySelector('[role=status]')?.textContent).toBe(
        'Removed 2 items, 6.0 GB free again.',
      ),
    )
    expect(clear).toHaveBeenCalledWith(['/files/old', '/files/big'])
    expect(button('Remove')?.disabled).toBe(true)
  })

  it('says so when the list cannot be made', async () => {
    await showCleanUp({
      games: [],
      list: () => Promise.reject(new Error('records unreadable')),
      clear: vi.fn(),
    })
    expect(document.querySelector('[role=status]')?.textContent).toContain('records unreadable')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(document.querySelector('[role=dialog]')).toBeNull()
  })
})

describe('the result', () => {
  it('lists the reasons and offers the runtimes', () => {
    const install = vi.fn()
    showCheckResult('<i>Lantern</i>', ['One.', 'Two.'], install)
    expect(document.querySelector('h3')?.textContent).toBe('Why <i>Lantern</i> may not start')
    expect(document.querySelectorAll('li')).toHaveLength(2)
    button('Install runtimes')!.click()
    expect(install).toHaveBeenCalledOnce()
    expect(document.querySelector('[role=dialog]')).toBeNull()
  })

  it('says when nothing is wrong', () => {
    showCheckResult('Lantern', [])
    expect(document.querySelector('h3')?.textContent).toBe('Nothing is wrong with Lantern')
    expect(document.activeElement?.textContent).toBe('Close')
  })
})
