// Ambient globals the member SPA reads off `window` / `navigator`. Declared
// here so `tsc` accepts the property access; runtime guards stay the safety net.

interface Navigator {
  userAgentData?: { mobile?: boolean; platform?: string }
}

interface Window {
  __odLoadingIcon?: unknown
  __odLoadingIconPending?: Promise<unknown> | null
}
