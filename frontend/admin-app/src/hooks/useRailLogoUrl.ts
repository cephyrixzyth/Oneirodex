import { useSyncExternalStore } from 'react'
import { DEFAULT_RAIL_LOGO_URL } from '@oneirodex/ui'

const eventName = 'od:rail-logo-url'
const root = () => document.getElementById('admin-app-root')
const read = () => root()?.dataset.railLogoUrl || DEFAULT_RAIL_LOGO_URL

function subscribe(listener: () => void) {
  window.addEventListener(eventName, listener)
  return () => window.removeEventListener(eventName, listener)
}

export function useRailLogoUrl() {
  return useSyncExternalStore(subscribe, read, () => DEFAULT_RAIL_LOGO_URL)
}

export function updateRailLogoUrl(url: string) {
  const element = root()
  if (!element) return
  element.dataset.railLogoUrl = url
  window.dispatchEvent(new Event(eventName))
}
