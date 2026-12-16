const OS_LABELS: Record<string, string> = { windows: 'Windows', mac: 'macOS', linux: 'Linux' }

/** "Windows · Linux" from the details payload's store_specs.platforms, or '' when unknown. */
export function osSupportText(storeSpecs: unknown): string {
  const platforms = (storeSpecs as { platforms?: unknown } | null | undefined)?.platforms
  if (!Array.isArray(platforms)) return ''
  return platforms
    .map((key) => OS_LABELS[String(key)])
    .filter(Boolean)
    .join(' · ')
}
