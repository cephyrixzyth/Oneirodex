import { getJson, postJson } from './client'

/** A device waiting to be paired by short code (INSP-12). */
export interface PendingPairing {
  device_name: string
  preset: 'companion' | 'thin' | 'handheld'
  code: string
}

export async function lookupPairing(code: string) {
  return (await getJson(`/api/pairing/approve?code=${encodeURIComponent(code)}`)) as PendingPairing
}

export async function approvePairing(code: string) {
  return (await postJson('/api/pairing/approve', { code })) as {
    device_name: string
    approved: boolean
  }
}
