import { useEffect, useState } from 'react'

/**
 * The strongest colour in RGBA pixels, as an `rgb()` string.
 *
 * Pixels are sorted into twelve hue bins weighted by how colourful they are, so
 * a small bright logo beats a large grey sky. Cover art without a real colour
 * (black and white scans) gives null and the page keeps its theme.
 */
export function dominantColor(pixels: ArrayLike<number>): string | null {
  const bins = Array.from({ length: 12 }, () => ({ weight: 0, r: 0, g: 0, b: 0 }))
  let total = 0
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const [r, g, b, alpha] = [pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]]
    if (alpha < 128) continue
    total += 1
    const max = Math.max(r, g, b)
    const spread = max - Math.min(r, g, b)
    // Near-black and near-grey pixels carry no usable hue.
    if (max < 40 || spread < 28) continue
    let hue: number
    if (max === r) hue = ((g - b) / spread + 6) % 6
    else if (max === g) hue = (b - r) / spread + 2
    else hue = (r - g) / spread + 4
    const bin = bins[Math.floor(hue * 2) % 12]
    const weight = spread / 255
    bin.weight += weight
    bin.r += r * weight
    bin.g += g * weight
    bin.b += b * weight
  }
  const best = bins.reduce((a, b) => (b.weight > a.weight ? b : a))
  if (!total || best.weight / total < 0.01) return null
  const channel = (value: number) => Math.round(value / best.weight)
  return `rgb(${channel(best.r)} ${channel(best.g)} ${channel(best.b)})`
}

const SAMPLE_WIDTH = 24
const SAMPLE_HEIGHT = 36

/** Reads the colour out of a cover this server serves; other hosts give null. */
export function useCoverTint(src: string | null | undefined): string | null {
  const [tint, setTint] = useState<{ src: string; color: string | null } | null>(null)

  useEffect(() => {
    if (!src || new URL(src, window.location.origin).origin !== window.location.origin) return
    let live = true
    const image = new Image()
    image.onload = () => {
      if (!live) return
      try {
        const canvas = document.createElement('canvas')
        canvas.width = SAMPLE_WIDTH
        canvas.height = SAMPLE_HEIGHT
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) return
        context.drawImage(image, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT)
        const { data } = context.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT)
        setTint({ src, color: dominantColor(data) })
      } catch {
        /* A browser that blocks canvas reads keeps the theme's own colours. */
      }
    }
    image.src = src
    return () => {
      live = false
    }
  }, [src])

  return tint && tint.src === src ? tint.color : null
}
