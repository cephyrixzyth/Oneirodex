import { prefersLessMotion } from '@oneirodex/ui'
import { useEffect, useRef } from 'react'
import type { OneiPlace } from '../story'
import { slotAndLight } from '../oneiClock'
import { Director } from './director'
import { isFestive, Painter } from './painter'
import { paletteFrom, readTokens } from './palette'
import { Stage } from './stage'

export interface ShowMoment {
  place: OneiPlace
  caption: string
}

/** Most pixels painted per frame; a 4K TV gets a scaled-up picture instead of a slow one. */
const MOST_PIXELS = 2_800_000
/** A frame that took longer than this counts as slow. */
const SLOW_FRAME_S = 1 / 34

/**
 * Onei's show (docs/dev/onei-story.md): the city with everybody moving in it,
 * for as long as it is on screen. Each run plays in a new order. Where the
 * browser cannot draw it, `onUnavailable` lets the caller show the still scene.
 *
 * Someone who prefers reduced motion gets the calm version: the same routines,
 * without shaking, flicker, fast weather or sweeping scene changes. The show
 * only starts when nobody is using the page, and any input ends it.
 */
export function OneiShow({
  night,
  onMoment,
  onUnavailable,
}: {
  night: number
  onMoment: (moment: ShowMoment) => void
  onUnavailable: () => void
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const nightRef = useRef(night)
  const handlers = useRef({ onMoment, onUnavailable })
  useEffect(() => {
    nightRef.current = night
    handlers.current = { onMoment, onUnavailable }
  }, [night, onMoment, onUnavailable])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d', { alpha: false })
    const tokens = canvas?.parentElement ? readTokens(canvas.parentElement) : null
    if (!canvas || !ctx || !tokens) {
      handlers.current.onUnavailable()
      return undefined
    }
    const today = new Date()
    const stage = new Stage(today.getTime())
    stage.calm = prefersLessMotion()
    const painter = new Painter(ctx, paletteFrom(tokens), isFestive(today))
    const director = new Director(stage, nightRef.current, slotAndLight(today).slot, today)
    stage.spawn(director.run())

    let quality = 1
    const fit = () => {
      const { clientWidth, clientHeight } = canvas
      const ratio = Math.min(
        window.devicePixelRatio || 1,
        Math.sqrt(MOST_PIXELS / Math.max(1, clientWidth * clientHeight)),
      )
      stage.viewWidth = painter.resize(
        clientWidth * ratio * quality,
        clientHeight * ratio * quality,
      )
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(canvas)

    let frame = 0
    let last = 0
    let slow = 0
    let shown = ''
    const tick = (now: number) => {
      frame = window.requestAnimationFrame(tick)
      const elapsed = last ? (now - last) / 1000 : 1 / 60
      // Fast monitors do not need more than about 60 frames a second here.
      if (elapsed < 1 / 75) return
      last = now
      // On a slow machine, paint fewer pixels rather than fewer frames.
      slow = Math.max(0, slow + (elapsed > SLOW_FRAME_S && elapsed < 0.5 ? 1 : -0.5))
      if (slow > 45 && quality > 0.45) {
        slow = 0
        quality *= 0.78
        fit()
      }
      director.night = nightRef.current
      stage.update(Math.min(0.05, elapsed))
      painter.paint(stage)
      const moment = `${stage.place}|${stage.caption}`
      if (moment !== shown) {
        shown = moment
        handlers.current.onMoment({ place: stage.place, caption: stage.caption })
      }
    }
    frame = window.requestAnimationFrame(tick)
    return () => {
      window.cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [])

  return <canvas ref={canvasRef} className="od-onei-idle__show" aria-hidden="true" />
}
