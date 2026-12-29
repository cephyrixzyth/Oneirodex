let installed = false

/** The tab icon is its own image, so it needs a copy of the page's accent. */
export function installThemeFavicon() {
  if (installed) return
  installed = true

  const glyph = new Image()
  glyph.onload = () => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const context = canvas.getContext('2d')
    if (!context) return

    const root = document.documentElement
    const probe = document.createElement('span')
    probe.hidden = true
    probe.style.color = 'var(--od-accent)'
    document.body.append(probe)

    const icon = document.createElement('link')
    icon.rel = 'icon'
    icon.type = 'image/png'
    icon.sizes.add('64x64')

    let lastColor = ''
    let frame = 0
    const schedule = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const style = getComputedStyle(probe)
        if (!style.getPropertyValue('--od-accent').trim()) return
        const color = style.color
        if (color === lastColor || color === 'rgba(0, 0, 0, 0)') return

        context.globalCompositeOperation = 'source-over'
        context.clearRect(0, 0, canvas.width, canvas.height)
        context.drawImage(glyph, 0, 0, canvas.width, canvas.height)
        context.globalCompositeOperation = 'source-in'
        context.fillStyle = color
        context.fillRect(0, 0, canvas.width, canvas.height)
        try {
          icon.href = canvas.toDataURL('image/png')
        } catch {
          return
        }
        if (!icon.isConnected) {
          // A browser may prefer a fixed-size PNG over a newly added link.
          document.head.querySelectorAll('link[rel~="icon"]').forEach((link) => link.remove())
          document.head.append(icon)
        }
        lastColor = color
      })
    }

    new MutationObserver(schedule).observe(root, {
      attributes: true,
      attributeFilter: ['style', 'class', 'data-theme', 'data-era'],
    })
    document.addEventListener(
      'load',
      (event) => {
        if (event.target instanceof HTMLLinkElement && event.target.rel === 'stylesheet') schedule()
      },
      true,
    )
    schedule()
  }
  // Change `v` with the file, so a cached older drawing is not used again.
  glyph.src = '/static/newstyle/oneirodex_glyph.svg?v=20261229'
}
