/**
 * Runtime redistributables inside installed PC games (INSP-14).
 *
 * After an install on Windows the companion looks for the runtime installers
 * a game ships (Visual C++, DirectX, .NET, XNA, OpenAL, PhysX) and offers
 * "Install runtimes". Each one runs with its own unattended switches and its
 * own Windows elevation prompt. What ran is remembered per game, so the
 * button goes away once everything has been installed.
 */
import { invoke } from '@tauri-apps/api/core'

export interface Redist {
  kind: string
  label: string
  path: string
  args: string[]
}

interface RedistState {
  found: Redist[]
  done: string[]
}

const STORE_KEY = 'od-redists'

function readStore(): Record<string, RedistState> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORE_KEY) || '{}')
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, RedistState>) : {}
  } catch {
    return {}
  }
}

function writeStore(store: Record<string, RedistState>): void {
  localStorage.setItem(STORE_KEY, JSON.stringify(store))
}

/** Installers found for a game that have not run successfully yet. */
export function pendingRedists(gameUuid: string): Redist[] {
  const state = readStore()[gameUuid]
  if (!state || !Array.isArray(state.found)) return []
  const done = new Set(Array.isArray(state.done) ? state.done : [])
  return state.found.filter((item) => !done.has(item.path))
}

export async function scanRedists(gameUuid: string, installPath: string): Promise<Redist[]> {
  const found = await invoke<Redist[]>('redist_scan', { path: installPath })
  const store = readStore()
  const done = store[gameUuid]?.done ?? []
  store[gameUuid] = { found, done: done.filter((path) => found.some((f) => f.path === path)) }
  writeStore(store)
  return pendingRedists(gameUuid)
}

export function forgetRedists(gameUuid: string): void {
  const store = readStore()
  delete store[gameUuid]
  writeStore(store)
}

/** Exit codes installers use for "done" or "already newer": 3010 asks for a reboot. */
export function redistSucceeded(code: number): boolean {
  return code === 0 || code === 3010 || code === 1638 || code === 5100
}

export interface RedistRunReport {
  installed: string[]
  failed: { label: string; code: number | string }[]
  rebootSuggested: boolean
}

/** Run every pending installer in turn; stops nothing on one failure. */
export async function runPendingRedists(
  gameUuid: string,
  installPath: string,
  onStep: (label: string, index: number, total: number) => void = () => {},
): Promise<RedistRunReport> {
  const pending = pendingRedists(gameUuid)
  const report: RedistRunReport = { installed: [], failed: [], rebootSuggested: false }
  for (const [index, item] of pending.entries()) {
    onStep(item.label, index + 1, pending.length)
    try {
      const code = await invoke<number>('redist_run', { root: installPath, path: item.path })
      if (redistSucceeded(code)) {
        report.installed.push(item.label)
        if (code === 3010) report.rebootSuggested = true
        const store = readStore()
        const state = store[gameUuid]
        if (state) {
          state.done = Array.from(new Set([...(state.done ?? []), item.path]))
          writeStore(store)
        }
      } else {
        report.failed.push({ label: item.label, code })
      }
    } catch (error) {
      report.failed.push({ label: item.label, code: String(error) })
    }
  }
  return report
}

export function describeRedistReport(report: RedistRunReport): string {
  const parts: string[] = []
  if (report.installed.length) parts.push(`Installed ${report.installed.join(', ')}.`)
  if (report.failed.length) {
    parts.push(`Did not finish: ${report.failed.map((f) => `${f.label} (${f.code})`).join(', ')}.`)
  }
  if (report.rebootSuggested) parts.push('Restart Windows before playing.')
  return parts.join(' ') || 'No runtimes to install.'
}
