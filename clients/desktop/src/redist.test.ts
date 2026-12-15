// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import { invoke } from '@tauri-apps/api/core'
import {
  describeRedistReport,
  pendingRedists,
  redistSucceeded,
  runPendingRedists,
  scanRedists,
} from './redist'

const G = '0f8fad5b-d9cb-469f-a165-70867728950e'
const vc = { kind: 'vcredist', label: 'Visual C++ runtime (64-bit)', path: 'C:/g/vc.exe', args: [] }
const dx = {
  kind: 'directx',
  label: 'DirectX (June 2010) runtime',
  path: 'C:/g/DXSETUP.exe',
  args: [],
}

beforeEach(() => {
  vi.mocked(invoke).mockReset()
  localStorage.clear()
})

describe('runtime redistributables', () => {
  it('remembers what a scan found', async () => {
    vi.mocked(invoke).mockResolvedValue([vc, dx])
    expect(await scanRedists(G, 'C:/g')).toHaveLength(2)
    expect(invoke).toHaveBeenCalledWith('redist_scan', { path: 'C:/g' })
    expect(pendingRedists(G)).toHaveLength(2)
  })

  it('runs each installer and keeps failures pending', async () => {
    vi.mocked(invoke).mockResolvedValueOnce([vc, dx])
    await scanRedists(G, 'C:/g')
    vi.mocked(invoke).mockResolvedValueOnce(3010).mockResolvedValueOnce(1603)
    const steps: string[] = []
    const report = await runPendingRedists(G, 'C:/g', (label) => steps.push(label))
    expect(steps).toEqual([vc.label, dx.label])
    expect(invoke).toHaveBeenCalledWith('redist_run', { root: 'C:/g', path: vc.path })
    expect(report).toEqual({
      installed: [vc.label],
      failed: [{ label: dx.label, code: 1603 }],
      rebootSuggested: true,
    })
    expect(pendingRedists(G)).toEqual([dx])
    expect(describeRedistReport(report)).toBe(
      'Installed Visual C++ runtime (64-bit). Did not finish: DirectX (June 2010) runtime (1603). Restart Windows before playing.',
    )
  })

  it('treats already-installed exit codes as success', () => {
    expect(redistSucceeded(0)).toBe(true)
    expect(redistSucceeded(1638)).toBe(true)
    expect(redistSucceeded(1603)).toBe(false)
  })
})
