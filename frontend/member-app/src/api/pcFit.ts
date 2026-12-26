import { getJson, putJson } from './client'

export interface PcSpecs {
  cpu: string | null
  gpu: string | null
  ram_gb: number | null
  free_gb: number | null
}

export type FitVerdict = 'ok' | 'close' | 'below' | 'unknown'

export interface Fit {
  verdict: FitVerdict
  parts: {
    part: 'processor' | 'graphics' | 'memory' | 'storage'
    needs: string
    have: string | null
    verdict: FitVerdict
  }[]
}

export interface CanRun {
  specs: PcSpecs
  /** Whether the saved processor and graphics card were recognised. */
  known: { cpu: boolean; gpu: boolean }
  minimum: Fit | null
  recommended: Fit | null
}

export async function fetchCanRun(
  gameUuid: string,
  { signal }: { signal?: AbortSignal } = {},
): Promise<CanRun> {
  return getJson(`/api/games/${encodeURIComponent(gameUuid)}/can-run`, { signal })
}

export async function savePcSpecs(specs: Record<keyof PcSpecs, string>): Promise<void> {
  await putJson('/api/me/pc', specs)
}
