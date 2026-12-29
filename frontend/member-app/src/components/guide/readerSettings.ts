/** How big the letters are in the reader, kept on this device. */
const KEY = 'od.reader.size'

export const SIZES = [0.85, 1, 1.15, 1.35, 1.6, 1.9]

export function readSize(): number {
  try {
    const kept = Number(window.localStorage.getItem(KEY))
    return SIZES.includes(kept) ? kept : 1
  } catch {
    return 1
  }
}

export function nextSize(size: number, step: 1 | -1): number {
  const next = SIZES[SIZES.indexOf(size) + step] ?? size
  try {
    window.localStorage.setItem(KEY, String(next))
  } catch {
    /* It lasts while the reader is open. */
  }
  return next
}
