/**
 * Paints one frame of the show: sky, the place's layers, lamps, Onei and the
 * residents, water, weather and light. Layers are painted once per visit
 * (scenery.ts); everything else is drawn fresh each frame.
 */
import { drawHeld, drawItem, drawKiteString, drawTram } from './actors'
import { drawArms, drawOnei } from './crab'
import { drawCat, drawWick } from './folk'
import { clamp, lerp } from './motion'
import { css, mix, skyAt, type Palette, type Rgb, type Sky } from './palette'
import { halo, LAYER_H, LAYER_W, paintLayer, PARALLAX, type LayerName } from './scenery'
import { GROUND, WATER_LINE, WORLD_W, type Lamp, type Particle, type Stage } from './stage'

type Ctx = CanvasRenderingContext2D
const LAYERS: LayerName[] = ['far', 'mid', 'main', 'front', 'near']

const fract = (v: number) => v - Math.floor(v)

export function isFestive(today: Date): boolean {
  return today.getMonth() === 11 && today.getDate() >= 18 && today.getDate() <= 26
}

const FAR = new Set<Particle['kind']>(['firework', 'ember'])

export class Painter {
  private layers = new Map<LayerName, HTMLCanvasElement>()
  private paintedFor = ''
  private mirror = document.createElement('canvas')
  private glows = new Map<string, HTMLCanvasElement>()
  /** Canvas pixels per world unit, and where the world's top edge sits. */
  private scale = 1
  private top = 0
  private viewHeight = LAYER_H

  constructor(
    private readonly ctx: Ctx,
    private readonly p: Palette,
    private readonly festive: boolean,
  ) {}

  /** Fits the world to the canvas; returns how much of the street is in view. */
  resize(width: number, height: number): number {
    const canvas = this.ctx.canvas
    canvas.width = Math.max(1, Math.round(width))
    canvas.height = Math.max(1, Math.round(height))
    const view = clamp((canvas.width / canvas.height) * LAYER_H, 210, WORLD_W)
    this.scale = canvas.width / view
    this.viewHeight = canvas.height / this.scale
    // Tall screens get more sky and a little more ground.
    const spare = this.viewHeight - LAYER_H
    this.top = spare > 0 ? -spare * 0.72 : -spare * 0.8
    this.paintedFor = ''
    return view
  }

  paint(s: Stage): void {
    const { ctx, p } = this
    const overcast = s.weather === 'clear' ? 0 : s.weather === 'fog' ? 1 : 0.75
    const sky = skyAt(p, s.hour, overcast)
    this.paintLayers(s, sky)
    const jolt = s.calm ? 0 : s.shake
    const shakeX = Math.sin(s.time * 61) * jolt * 1.4
    const shakeY = Math.cos(s.time * 53) * jolt

    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
    this.drawSky(s, sky, overcast)
    this.world(s, 0.25, shakeX, shakeY)
    this.blit('far')
    this.world(s, 0.55, shakeX, shakeY)
    this.blit('mid')
    this.drawBeam(s)
    this.world(s, 1, shakeX, shakeY)
    for (const item of s.items) if (item.kind === 'leviathan') drawItem(ctx, s, p, item)
    this.blit('main')
    this.drawGate(s)
    this.drawPlaceLife(s)
    for (const item of s.items) {
      if (item.behind && item.kind !== 'leviathan') drawItem(ctx, s, p, item)
    }
    const inWater = s.setting.water
    if (!inWater) this.blit('front')
    this.drawLamps(s)
    if (!s.cat.near) drawCat(ctx, s, p)
    // Light in the sky is behind everyone.
    for (const particle of s.particles) if (FAR.has(particle.kind)) this.drawParticle(particle)
    const hue = (i: number) => this.hue(s, i)
    drawOnei(ctx, s, p, this.festive, hue)
    // What rides on the shell, then what a claw holds, then the claws closed on it.
    for (const item of s.items) if (item.grip === 'shell') drawItem(ctx, s, p, item)
    if (s.cat.near) drawCat(ctx, s, p)
    if (s.moonHeld > 0) this.drawMoon(s, true)
    drawHeld(ctx, s, p)
    for (const item of s.items) {
      if (item.kind !== 'gull' && (item.grip === 'l' || item.grip === 'r'))
        drawItem(ctx, s, p, item)
    }
    drawArms(ctx, s, p, hue)
    // The gull stands on the claw; everything else is held between its fingers.
    for (const item of s.items) {
      if (item.kind === 'gull' && item.grip && item.grip !== 'shell') drawItem(ctx, s, p, item)
    }
    this.drawMoths(s)
    if (inWater) {
      this.blit('front')
      this.drawWater(s, sky)
    } else if (s.weather === 'rain') this.reflect(s, GROUND + 8, 0.2)
    this.world(s, 1, shakeX, shakeY)
    for (const item of s.items) {
      if (!item.behind && (!item.grip || item.grip === 'hook')) drawItem(ctx, s, p, item)
    }
    drawKiteString(ctx, s, p)
    drawWick(ctx, s, p)
    drawTram(ctx, s, p)
    for (const particle of s.particles) if (!FAR.has(particle.kind)) this.drawParticle(particle)
    this.lampLight(s)
    this.world(s, PARALLAX.near, shakeX, shakeY)
    this.blit('near')
    this.drawWeather(s, sky)
    this.finish(s)
  }

  // ---- layers --------------------------------------------------------------

  private paintLayers(s: Stage, sky: Sky): void {
    const key = `${s.place}|${s.weather}|${s.marks.join()}|${this.scale}`
    if (key === this.paintedFor) return
    this.paintedFor = key
    for (const name of LAYERS) {
      let canvas = this.layers.get(name)
      if (!canvas) {
        canvas = document.createElement('canvas')
        this.layers.set(name, canvas)
      }
      canvas.width = Math.ceil(LAYER_W[name] * this.scale)
      canvas.height = Math.ceil(LAYER_H * this.scale)
      const ctx = canvas.getContext('2d')
      if (!ctx) continue
      ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0)
      paintLayer(ctx, name, { place: s.place, marks: s.marks, weather: s.weather, sky, p: this.p })
    }
  }

  /** Points the canvas at the world, seen from the camera, for a layer at some depth. */
  private world(s: Stage, depth: number, dx = 0, dy = 0): void {
    const x = s.camera * depth + dx
    this.ctx.setTransform(
      this.scale,
      0,
      0,
      this.scale,
      -x * this.scale,
      (-this.top + dy) * this.scale,
    )
  }

  private blit(name: LayerName): void {
    const canvas = this.layers.get(name)
    if (canvas) this.ctx.drawImage(canvas, 0, 0, LAYER_W[name], LAYER_H)
  }

  /** A ready-made glow; painting gradients every frame would cost far more. */
  private glow(color: Rgb, x: number, y: number, r: number, alpha: number): void {
    const key = css(color)
    let sprite = this.glows.get(key)
    if (!sprite) {
      sprite = document.createElement('canvas')
      sprite.width = 128
      sprite.height = 128
      const ctx = sprite.getContext('2d')
      if (ctx) halo(ctx, color, 64, 64, 64, 1)
      this.glows.set(key, sprite)
    }
    const { ctx } = this
    ctx.globalAlpha = clamp(alpha, 0, 1)
    ctx.drawImage(sprite, x - r, y - r, r * 2, r * 2)
    ctx.globalAlpha = 1
  }

  // ---- sky -----------------------------------------------------------------

  private drawSky(s: Stage, sky: Sky, overcast: number): void {
    const { ctx, p } = this
    const { width, height } = ctx.canvas
    const horizon = (GROUND - this.top) * this.scale
    const fall = ctx.createLinearGradient(0, 0, 0, horizon)
    fall.addColorStop(0, css(sky.top))
    fall.addColorStop(0.55, css(sky.mid))
    fall.addColorStop(1, css(sky.low))
    ctx.fillStyle = fall
    ctx.fillRect(0, 0, width, height)

    this.world(s, 0.04)
    const dim = (1 - overcast) * clamp(0.35 + Math.min(s.hour, 2 - s.hour) * 0.8, 0.3, 1)
    if (dim > 0.05) {
      const deep = GROUND - 30 - this.top
      for (let i = 0; i < 130; i += 1) {
        const x = fract(i * 0.61803) * 510
        const y = this.top + fract(i * 0.41421 + 0.13) ** 1.4 * deep
        const beat = s.calm ? 0.8 : 0.65 + 0.35 * Math.sin(s.time * (0.6 + fract(i * 0.37)) + i)
        const size = i % 11 === 0 ? 1.3 : i % 3 === 0 ? 0.8 : 0.5
        ctx.globalAlpha = dim * beat * (i % 11 === 0 ? 1 : 0.7)
        ctx.fillStyle = css(i % 7 === 0 ? mix(p.pale, p.accent2, 0.4) : p.pale)
        ctx.beginPath()
        ctx.arc(x, y, size * 0.62, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }
    if (s.moonHeld <= 0) this.drawMoon(s, false, 1 - overcast * 0.75)
    this.drawClouds(s, sky, overcast)
  }

  private drawMoon(s: Stage, held: boolean, alpha = 1): void {
    const { ctx, p } = this
    // The moon crosses the sky over the night, seen from wherever the camera is.
    const across = clamp(s.hour / 2, 0, 1)
    const depth = held ? 1 : 0.04
    const seen = s.camera * depth
    const skyX = seen + s.viewWidth * lerp(0.18, 0.84, across)
    const skyY = Math.max(this.top + 24, 34 - Math.sin(across * Math.PI) * 10)
    const [handX, handY] = s.clawTip('r')
    const k = s.moonHeld
    const x = lerp(skyX, handX, k)
    const y = lerp(skyY, handY, k)
    const r = lerp(12, 10, k)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    this.glow(
      mix(p.pale, p.warm, 0.25),
      x,
      y,
      48 + s.moonShine * 26,
      (0.34 + s.moonShine * 0.3) * alpha,
    )
    ctx.restore()
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.fillStyle = css(mix(p.pale, p.warm, 0.18))
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.clip()
    ctx.fillStyle = css(mix(p.pale, p.night, 0.3), 0.42)
    for (const [cx, cy, cr] of [
      [-4, -2, 2.8],
      [3, 3.4, 3.4],
      [4.4, -5, 1.7],
      [-3.4, 5.6, 1.6],
    ]) {
      ctx.beginPath()
      ctx.arc(x + cx, y + cy, cr, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.fillStyle = css(mix(p.night, p.info, 0.2), 0.32)
    ctx.beginPath()
    ctx.arc(x, y, r + 1, 0, Math.PI * 2)
    ctx.arc(x - 4, y - 3, r + 0.6, 0, Math.PI * 2, true)
    ctx.fill()
    ctx.restore()
  }

  private drawClouds(s: Stage, sky: Sky, overcast: number): void {
    const { ctx, p } = this
    const count = overcast > 0 ? 11 : 5
    const span = WORLD_W + 160
    const tone = mix(sky.mid, mix(sky.low, p.pale, 0.12), 0.6)
    this.world(s, 0.1)
    for (let i = 0; i < count; i += 1) {
      const drift = s.time * (1 + (i % 3) * 0.5) * (s.calm ? 0.4 : 1)
      const x = ((((i * 131.7 + drift) % span) + span) % span) - 80
      const y = Math.max(this.top + 12, 14) + ((i * 29) % 52)
      const w = 40 + ((i * 17) % 34)
      ctx.globalAlpha = 0.24 + overcast * 0.26
      ctx.fillStyle = css(tone)
      ctx.beginPath()
      for (const [ox, oy, rx, ry] of [
        [0, 0, 1, 0.12],
        [-0.35, -0.08, 0.42, 0.15],
        [0.12, -0.13, 0.46, 0.19],
        [0.5, -0.04, 0.36, 0.12],
      ]) {
        ctx.moveTo(x + (ox + rx) * w, y + oy * w)
        ctx.ellipse(x + ox * w, y + oy * w, rx * w, ry * w, 0, 0, Math.PI * 2)
      }
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }

  // ---- the place -----------------------------------------------------------

  private drawBeam(s: Stage): void {
    if (!s.marks.includes('lighthouse-beam')) return
    const { ctx, p } = this
    const home = s.place === 'lighthouse'
    this.world(s, home ? 1 : 0.25)
    const [x, y] = home ? [404, 56] : [34, 78]
    const turn = s.time * (s.calm ? 0.12 : 0.35)
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    const spread = Math.cos(turn)
    const length = 330 * spread
    const beam = ctx.createLinearGradient(x, y, x + length, y)
    beam.addColorStop(0, css(p.warm, 0.34 * Math.abs(spread)))
    beam.addColorStop(1, css(p.warm, 0))
    ctx.fillStyle = beam
    ctx.beginPath()
    ctx.moveTo(x, y - 1.5)
    ctx.lineTo(x + length, y - 34)
    ctx.lineTo(x + length, y + 20)
    ctx.lineTo(x, y + 1.5)
    ctx.fill()
    this.glow(p.warm, x, y, 14 + (1 - Math.abs(spread)) * 26, 0.9)
    ctx.restore()
  }

  /** The launch gate's bar, which Onei lifts between its two towers. */
  private drawGate(s: Stage): void {
    if (s.place !== 'gate') return
    const { ctx, p } = this
    const up = clamp(s.gate.value, 0, 1.15)
    const y = GROUND - 40 - up * 38
    const metal = mix(p.surface, p.pale, 0.22)
    ctx.save()
    ctx.beginPath()
    ctx.rect(194, 40, 92, GROUND - 40)
    ctx.clip()
    ctx.fillStyle = css(mix(metal, p.night, 0.35))
    for (let x = 200; x < 286; x += 11) ctx.fillRect(x, y, 3.4, 42)
    ctx.fillStyle = css(mix(metal, p.night, 0.15))
    ctx.fillRect(194, y + 6, 92, 3)
    ctx.fillRect(194, y + 28, 92, 3)
    ctx.restore()
    ctx.fillStyle = css(mix(metal, p.night, 0.3))
    ctx.beginPath()
    ctx.roundRect(168, 60, 144, 15, 3)
    ctx.fill()
    ctx.fillStyle = css(mix(metal, p.pale, 0.2))
    ctx.fillRect(168, 60, 144, 1.4)
    for (let i = 0; i < 7; i += 1) {
      const on = up > 0.5 ? 1 : 0.25
      ctx.fillStyle = css(mix(metal, p.accent, on))
      ctx.beginPath()
      ctx.arc(186 + i * 18, 67.5, 1.9, 0, Math.PI * 2)
      ctx.fill()
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      this.glow(p.accent, 186 + i * 18, 67.5, 9, on * 0.5)
      ctx.restore()
    }
  }

  /** Small things that never sit still: cabinet screens, humming masts, the docks' garland. */
  private drawPlaceLife(s: Stage): void {
    const { ctx, p } = this
    if (s.place === 'arcade') {
      for (const [i, lamp] of s.lamps.entries()) {
        for (const [k, dx] of [22, 42, 62].entries()) {
          const x = 4 + i * 96 + dx - 8
          ctx.fillStyle = css(mix(p.night, p.surface, 0.5))
          ctx.beginPath()
          ctx.roundRect(x, GROUND - 30, 15, 30, [3, 3, 0, 0])
          ctx.fill()
          if (lamp.dark) {
            ctx.fillStyle = css(mix(p.surface, p.pale, 0.1))
            for (let y = 0; y < 5; y += 1) ctx.fillRect(x + 1.5, GROUND - 27 + y * 3, 12, 2)
            continue
          }
          const hue = p.hues[(i + k) % 5]
          const beat = s.calm ? 0.7 : 0.6 + 0.3 * Math.sin(s.time * (2 + k) + i * 2)
          ctx.fillStyle = css(mix(p.night, hue, beat))
          ctx.fillRect(x + 2.5, GROUND - 26, 10, 8)
          ctx.fillStyle = css(p.pale, 0.85)
          const dot = fract(s.time * 0.4 + i * 0.3 + k * 0.4)
          ctx.fillRect(x + 3.4 + dot * 7, GROUND - 23 + Math.sin(dot * 9) * 2, 1.4, 1.4)
          ctx.fillStyle = css(hue)
          ctx.fillRect(x + 4, GROUND - 14, 1.8, 1.8)
          ctx.fillRect(x + 8, GROUND - 14, 1.8, 1.8)
          ctx.save()
          ctx.globalCompositeOperation = 'lighter'
          this.glow(hue, x + 7.5, GROUND - 21, 18, 0.3 * beat)
          ctx.restore()
        }
      }
    }
    if (s.place === 'grove' || (s.place === 'tramyard' && s.marks.includes('yard-mast'))) {
      const masts = s.place === 'grove' ? [78, 172, 266, 360, 454] : [470]
      const song = s.place === 'tramyard' || s.marks.includes('grove-song')
      ctx.lineWidth = 0.9
      for (const [i, x] of masts.entries()) {
        if (s.lamps[i]?.dark) continue
        if (s.place === 'tramyard') {
          ctx.fillStyle = css(mix(p.surface, p.pale, 0.2))
          ctx.fillRect(x - 0.8, 44, 1.6, GROUND - 44)
        }
        for (let k = 0; k < 3; k += 1) {
          const wave = fract(s.time * (s.calm ? 0.15 : 0.45) + k / 3 + i * 0.21)
          ctx.strokeStyle = css(song ? p.accent2 : p.warm, (1 - wave) * 0.7)
          ctx.beginPath()
          ctx.arc(x, 44, 3 + wave * (song ? 20 : 12), Math.PI * 1.15, Math.PI * 1.85)
          ctx.stroke()
        }
      }
    }
    if (s.place === 'docks' && s.marks.includes('docks-garland')) this.garland(s, 60, 90)
    if (this.festive) this.garland(s, 54, 120)
  }

  private garland(s: Stage, y: number, span: number): void {
    const { ctx, p } = this
    ctx.strokeStyle = css(mix(p.night, p.pale, 0.3))
    ctx.lineWidth = 0.6
    ctx.beginPath()
    for (let x = 0; x < WORLD_W; x += span) {
      ctx.moveTo(x, y)
      ctx.quadraticCurveTo(x + span / 2, y + 22, x + span, y)
    }
    ctx.stroke()
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    let i = 0
    for (let x = 5; x < WORLD_W; x += 10) {
      const k = fract(x / span)
      const sag = y + 44 * k * (1 - k) + 1.6
      const hue = p.hues[i % 5]
      const beat = s.calm ? 0.85 : 0.7 + 0.3 * Math.sin(s.time * 1.8 + i * 1.7)
      this.glow(hue, x, sag, 7, 0.8 * beat)
      ctx.fillStyle = css(mix(hue, p.pale, 0.35), beat)
      ctx.beginPath()
      ctx.arc(x, sag, 1.25, 0, Math.PI * 2)
      ctx.fill()
      i += 1
    }
    ctx.restore()
  }

  // ---- lamps ---------------------------------------------------------------

  private hue(s: Stage, i: number): Rgb {
    const { p } = this
    if (s.place === 'arcade') return p.hues[i % 5]
    if (s.place === 'gate' && i === 3 && s.marks.includes('gate-glass')) return p.info
    if (s.setting.lampStyle === 'grown') return mix(p.warm, p.leaf, 0.35)
    if (s.setting.lampStyle === 'fruit') return mix(p.warm, p.danger, 0.2)
    return p.warm
  }

  private level(s: Stage, lamp: Lamp, i: number): number {
    if (s.calm) return lamp.level
    const unsteady = s.place === 'arcade' && !s.marks.includes('arcade-steady')
    const flutter =
      Math.sin(s.time * 9 + i * 5) * Math.sin(s.time * 5.3 + i) * (unsteady ? 0.3 : 0.05)
    return lamp.level * (1 + flutter)
  }

  private drawLamps(s: Stage): void {
    const { ctx, p } = this
    const style = s.setting.lampStyle
    for (const [i, lamp] of s.lamps.entries()) {
      const { x } = lamp
      // Loose lamps float or sway with the water and the wind.
      const y = lamp.y + (style === 'shelf' ? Math.sin(s.time * 1.1 + i) * 1.2 : 0)
      const big = lamp.y < 80 && (s.place === 'lighthouse' || s.place === 'observatory')
      const level = this.level(s, lamp, i)
      const foot = s.setting.water ? WATER_LINE + 6 : GROUND + 5
      const iron = mix(mix(p.night, p.surface, 0.6), p.pale, 0.16)
      ctx.fillStyle = css(iron)
      if (style === 'post' && !big) {
        ctx.fillRect(x - 1.1, y + 6, 2.2, foot - y - 6)
        ctx.beginPath()
        ctx.roundRect(x - 3.6, foot - 3.5, 7.2, 4, 1)
        ctx.roundRect(x - 2.2, foot - 14, 4.4, 2, 1)
        ctx.roundRect(x - 3.4, y + 5, 6.8, 1.8, 0.8)
        ctx.moveTo(x - 5, y - 5.4)
        ctx.lineTo(x, y - 10)
        ctx.lineTo(x + 5, y - 5.4)
        ctx.fill()
      } else if (style === 'grown') {
        ctx.strokeStyle = css(p.leaf)
        ctx.lineWidth = 2.2
        ctx.beginPath()
        ctx.moveTo(x - 3, foot)
        ctx.bezierCurveTo(x - 9, foot - 14, x + 9, y + 22, x, y + 4)
        ctx.stroke()
        ctx.fillStyle = css(mix(p.leaf, p.pale, 0.12))
        for (const [dx, dy, tilt] of [
          [-6, 24, -0.6],
          [6, 16, 0.6],
        ]) {
          ctx.beginPath()
          ctx.ellipse(x + dx, y + dy, 6, 2.2, tilt, 0, Math.PI * 2)
          ctx.fill()
        }
      } else if (style === 'paper') {
        ctx.fillRect(x - 13, y - 14, 1.8, foot - y + 14)
        ctx.fillRect(x - 13, y - 14, 14, 1.4)
        ctx.fillRect(x - 0.3, y - 13, 0.6, 6)
      } else if (style === 'shelf') {
        ctx.fillStyle = css(mix(iron, p.warm, 0.2))
        ctx.beginPath()
        ctx.roundRect(x - 16, y + 32, 32, 4, 1.5)
        ctx.fill()
        for (let k = 0; k < 6; k += 1) {
          ctx.fillStyle = css(mix(p.surface, p.hues[(k + i) % 5], 0.5))
          ctx.fillRect(x - 13 + k * 3, y + 24 + (k % 2), 2.4, 8 - (k % 2))
        }
        ctx.fillStyle = css(iron)
        ctx.fillRect(x + 8, y + 5, 1.6, 27)
      }
      const bx = style === 'shelf' ? x + 8.8 : x
      const hue = this.hue(s, i)
      const glass = mix(mix(p.night, p.surface, 0.7), mix(hue, p.pale, 0.42), clamp(level, 0, 1))
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      this.glow(hue, bx, y, (big ? 60 : 42) * (0.6 + level * 0.4), level * 0.62)
      ctx.restore()
      ctx.fillStyle = css(glass)
      ctx.beginPath()
      if (style === 'paper') ctx.ellipse(x, y, 5.4, 7, 0, 0, Math.PI * 2)
      else if (style === 'post' && !big)
        ctx.roundRect(x - 3.8, y - 5.4, 7.6, 10.6, [1.4, 1.4, 2.6, 2.6])
      else ctx.arc(bx, y, big ? 6.4 : 4.6, 0, Math.PI * 2)
      ctx.fill()
      if (style === 'paper') {
        ctx.strokeStyle = css(p.night, 0.25)
        ctx.lineWidth = 0.5
        for (const dy of [-3.4, 0, 3.4]) {
          ctx.beginPath()
          ctx.moveTo(x - 4.8, y + dy)
          ctx.lineTo(x + 4.8, y + dy)
          ctx.stroke()
        }
      }
      ctx.fillStyle = css(p.pale, clamp(level, 0, 1) * 0.8)
      ctx.beginPath()
      ctx.arc(bx, y + 0.4, big ? 2.6 : 1.7, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  /** Light falling on the street and on everyone in it. */
  private lampLight(s: Stage): void {
    const { ctx } = this
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (const [i, lamp] of s.lamps.entries()) {
      const level = this.level(s, lamp, i)
      if (level < 0.02) continue
      const hue = this.hue(s, i)
      this.glow(hue, lamp.x, lamp.y + 10, 72, level * 0.11)
      if (s.setting.water) continue
      ctx.save()
      ctx.translate(lamp.x, GROUND + 12)
      ctx.scale(1, 0.2)
      this.glow(hue, 0, 0, 56, level * 0.42)
      ctx.restore()
    }
    ctx.restore()
  }

  private drawMoths(s: Stage): void {
    if (!s.moths.shown) return
    const { ctx, p } = this
    ctx.save()
    ctx.globalCompositeOperation = 'lighter'
    for (const moth of s.moths.swarm) this.glow(p.warm, moth.x, moth.y, 7, 0.36)
    ctx.restore()
    ctx.fillStyle = css(mix(p.warm, p.pale, 0.6))
    for (const moth of s.moths.swarm) {
      const beat = Math.abs(Math.sin(s.time * (s.calm ? 5 : 16) + moth.seed))
      ctx.beginPath()
      ctx.ellipse(moth.x - 1, moth.y, 0.5 + beat * 0.9, 1.3, -0.5, 0, Math.PI * 2)
      ctx.ellipse(moth.x + 1, moth.y, 0.5 + beat * 0.9, 1.3, 0.5, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  // ---- water and weather ---------------------------------------------------

  private drawWater(s: Stage, sky: Sky): void {
    const { ctx, p } = this
    // Water below the painted layer, on tall screens.
    this.reflect(s, WATER_LINE, 0.5)
    this.world(s, 1)
    const o = s.onei
    ctx.strokeStyle = css(mix(sky.low, p.pale, 0.35), 0.5)
    ctx.lineWidth = 0.8
    if (o.sink.value > 1 && o.sink.value < 90) {
      for (let k = 0; k < 2; k += 1) {
        const wave = fract(s.time * 0.4 + k / 2)
        ctx.globalAlpha = (1 - wave) * 0.7
        ctx.beginPath()
        ctx.ellipse(o.x, WATER_LINE + 1.5, 40 + wave * 20, 2 + wave * 2.4, 0, 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }
    ctx.fillStyle = css(mix(sky.low, p.pale, 0.4))
    for (let i = 0; i < 46; i += 1) {
      const depth = fract(i * 0.618)
      const x = fract(i * 0.381 + s.time * 0.004 * (1 + depth)) * WORLD_W
      const y = WATER_LINE + 2 + depth * 32
      const beat = Math.sin(s.time * (0.8 + depth) + i * 2.4)
      if (beat < 0) continue
      ctx.globalAlpha = beat * 0.3
      ctx.fillRect(x, y, 5 + depth * 12, 0.5 + depth * 0.4)
    }
    ctx.globalAlpha = 1
  }

  /** Mirrors what stands above a line into the water or wet street below it. */
  private reflect(s: Stage, line: number, alpha: number): void {
    const { ctx, mirror, scale } = this
    const canvas = ctx.canvas
    const y = (line - this.top) * scale
    const drop = canvas.height - y
    if (drop < 2) return
    const tall = Math.min(y, drop * 2.1)
    mirror.width = Math.ceil(canvas.width / 2)
    mirror.height = Math.ceil(drop / 2)
    const m = mirror.getContext('2d')
    if (!m) return
    m.setTransform(1, 0, 0, -1, 0, mirror.height)
    m.drawImage(canvas, 0, y - tall, canvas.width, tall, 0, 0, mirror.width, mirror.height)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    const band = Math.max(2, 1.5 * scale)
    for (let at = 0; at < drop; at += band) {
      const depth = at / drop
      const wave = Math.sin(s.time * 1.9 + at / (3.2 * scale)) * (0.5 + depth * 2.6) * scale
      ctx.globalAlpha = alpha * (1 - depth * 0.65)
      ctx.drawImage(
        mirror,
        0,
        at / 2,
        mirror.width,
        Math.min(band / 2, mirror.height - at / 2),
        wave,
        y + at,
        canvas.width,
        band,
      )
    }
    ctx.globalAlpha = 1
  }

  private drawWeather(s: Stage, sky: Sky): void {
    if (s.weather === 'clear') return
    const { ctx, p } = this
    const pace = s.calm ? 0.4 : 1
    this.world(s, 0)
    const h = this.viewHeight
    const w = s.viewWidth
    if (s.weather === 'rain') {
      ctx.lineCap = 'round'
      for (const near of [0, 1]) {
        ctx.strokeStyle = css(mix(p.info, p.pale, 0.4), near ? 0.42 : 0.2)
        ctx.lineWidth = near ? 0.7 : 0.45
        ctx.beginPath()
        const count = s.calm ? 45 : 90
        for (let i = 0; i < count; i += 1) {
          const fall = fract(i * 0.731 + s.time * (near ? 1.5 : 1.05) * pace + fract(i * 0.37))
          const x = fract(i * 0.618 + near * 0.3 - s.camera * 0.002 * (1 + near)) * (w + 40) - 10
          const y = this.top + fall * (h + 20) - 10
          const len = near ? 11 : 7
          ctx.moveTo(x - fall * 16, y)
          ctx.lineTo(x - fall * 16 - len * 0.16, y + len)
        }
        ctx.stroke()
      }
      if (!s.setting.water) {
        ctx.strokeStyle = css(p.pale, 0.35)
        ctx.lineWidth = 0.5
        for (let i = 0; i < 22; i += 1) {
          const beat = fract(s.time * 1.4 * pace + i * 0.37)
          const seed = Math.floor(s.time * 1.4 * pace + i * 0.37) * 7 + i
          ctx.globalAlpha = 1 - beat
          ctx.beginPath()
          const y = GROUND + 10 + fract(seed * 0.71) * 28
          ctx.ellipse(fract(seed * 0.618) * w, y, 1 + beat * 4, 0.4 + beat, 0, 0, Math.PI * 2)
          ctx.stroke()
        }
        ctx.globalAlpha = 1
      }
    } else if (s.weather === 'snow') {
      ctx.fillStyle = css(p.pale)
      for (let i = 0; i < 130; i += 1) {
        const size = 0.5 + fract(i * 0.29) * 1.3
        const fall = fract(i * 0.731 + s.time * (0.03 + size * 0.03) * pace)
        const sway = Math.sin(s.time * 0.7 + i) * 6
        const x = fract(i * 0.618 - s.camera * 0.0012 * size) * (w + 20) - 10 + sway
        ctx.globalAlpha = 0.4 + size * 0.28
        ctx.beginPath()
        ctx.arc(x, this.top + fall * (h + 8) - 4, size, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    } else {
      const bank = mix(sky.low, p.pale, 0.28)
      for (let i = 0; i < 7; i += 1) {
        const span = w + 260
        const drift = i * 97 + s.time * (3 + (i % 3) * 2) * pace - s.camera * 0.4
        const x = (((drift % span) + span) % span) - 130
        ctx.save()
        ctx.translate(x, 104 + ((i * 23) % 58))
        ctx.scale(1, 0.17)
        this.glow(bank, 0, 0, 120, 0.5)
        ctx.restore()
      }
    }
  }

  private drawParticle(particle: Particle): void {
    const { ctx, p } = this
    const { x, y, size } = particle
    const k = particle.age / particle.life
    const fade = 1 - k
    const hue = p.hues[particle.hue % 5]
    if (particle.kind === 'spark' || FAR.has(particle.kind)) {
      ctx.save()
      ctx.globalCompositeOperation = 'lighter'
      this.glow(hue, x, y, 4 + size * 3, fade * 0.8)
      ctx.restore()
      ctx.fillStyle = css(mix(hue, p.pale, 0.5), fade)
      ctx.beginPath()
      ctx.arc(x, y, size * 0.8 * (0.4 + fade * 0.6), 0, Math.PI * 2)
      ctx.fill()
    } else if (particle.kind === 'drop') {
      ctx.fillStyle = css(mix(p.info, p.pale, 0.55), fade * 0.85)
      ctx.beginPath()
      ctx.ellipse(x, y, size * 0.8, size * 1.4, 0, 0, Math.PI * 2)
      ctx.fill()
    } else if (particle.kind === 'ripple') {
      ctx.strokeStyle = css(p.pale, fade * 0.45)
      ctx.lineWidth = 0.7
      ctx.beginPath()
      ctx.ellipse(x, y, (3 + k * 18) * size, (0.6 + k * 2.6) * size, 0, 0, Math.PI * 2)
      ctx.stroke()
    } else if (particle.kind === 'dust' || particle.kind === 'puff' || particle.kind === 'flake') {
      ctx.fillStyle = css(
        mix(p.pale, p.night, particle.kind === 'dust' ? 0.35 : 0.05),
        fade * (particle.kind === 'puff' ? 0.55 : 0.4),
      )
      ctx.beginPath()
      ctx.arc(x, y, size * (1.2 + k * 3.4), 0, Math.PI * 2)
      ctx.fill()
    } else {
      this.drawEmote(particle, fade, k)
    }
  }

  private drawEmote(particle: Particle, fade: number, k: number): void {
    const { ctx, p } = this
    const sway = Math.sin(k * 7) * 2
    ctx.save()
    ctx.translate(particle.x + sway, particle.y)
    ctx.globalAlpha = Math.min(1, fade * 2) * 0.95
    const size = 0.8 + k * 0.5
    ctx.scale(size, size)
    if (particle.kind === 'heart') {
      ctx.fillStyle = css(p.danger)
      ctx.beginPath()
      ctx.moveTo(0, 3.6)
      ctx.bezierCurveTo(-6, -1, -3.4, -5, 0, -2)
      ctx.bezierCurveTo(3.4, -5, 6, -1, 0, 3.6)
      ctx.fill()
    } else if (particle.kind === 'zzz') {
      ctx.strokeStyle = css(p.pale)
      ctx.lineWidth = 1.2
      ctx.lineJoin = 'round'
      ctx.beginPath()
      ctx.moveTo(-3, -3)
      ctx.lineTo(3, -3)
      ctx.lineTo(-3, 3)
      ctx.lineTo(3, 3)
      ctx.stroke()
    } else {
      const hue = mix(p.hues[particle.hue % 5], p.pale, 0.3)
      ctx.fillStyle = css(hue)
      ctx.strokeStyle = css(hue)
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.ellipse(-1.6, 3, 2.3, 1.7, -0.3, 0, Math.PI * 2)
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(0.4, 2.6)
      ctx.lineTo(0.4, -5)
      ctx.quadraticCurveTo(4.6, -4, 4, -0.6)
      ctx.stroke()
    }
    ctx.restore()
  }

  // ---- last touches --------------------------------------------------------

  private finish(s: Stage): void {
    const { ctx, p } = this
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    const { width, height } = ctx.canvas
    // Below the painted world, on tall screens.
    const end = (LAYER_H - this.top) * this.scale
    if (end < height) {
      const ground = mix(p.night, [0, 0, 0], 0.45)
      const blend = 18 * this.scale
      const fall = ctx.createLinearGradient(0, end - blend, 0, end)
      fall.addColorStop(0, css(ground, 0))
      fall.addColorStop(1, css(ground))
      ctx.fillStyle = fall
      ctx.fillRect(0, end - blend, width, height - end + blend)
    }
    const dark = mix(p.night, [0, 0, 0], 0.5)
    const edge = ctx.createRadialGradient(
      width / 2,
      height * 0.52,
      Math.min(width, height) * 0.45,
      width / 2,
      height * 0.52,
      Math.hypot(width, height) * 0.58,
    )
    edge.addColorStop(0, css(dark, 0))
    edge.addColorStop(1, css(dark, 0.62))
    ctx.fillStyle = edge
    ctx.fillRect(0, 0, width, height)
    if (s.curtain >= 1) return
    // The scene opens and closes like an eye, around Onei.
    ctx.fillStyle = css(dark)
    ctx.beginPath()
    ctx.rect(0, 0, width, height)
    if (s.calm) {
      ctx.globalAlpha = 1 - s.curtain
    } else if (s.curtain > 0.005) {
      const x = clamp((s.onei.x - s.camera) * this.scale, width * 0.12, width * 0.88)
      const y = (GROUND - 42 - this.top) * this.scale
      ctx.arc(x, y, s.curtain ** 1.6 * Math.hypot(width, height), 0, Math.PI * 2, true)
    }
    ctx.fill()
    ctx.globalAlpha = 1
  }
}
