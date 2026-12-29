import * as THREE from 'three'
import type { ArcadeThing, ThingKind } from '../../api/arcade'
import { canvasTexture, fitFont } from '../cabinetArt'
import { kit } from '../kit'
import type { ScreenPlace } from './models'

type Vector = [number, number, number]
const shade = (color: string, by: number) =>
  `#${new THREE.Color(color).offsetHSL(0, 0, by).getHexString()}`

/** Displays on the things of a bar and a cinema. */
export const EXTRA_SCREENS: Partial<Record<ThingKind, ScreenPlace>> = {
  boombox: { width: 0.13, height: 0.055, at: [0, 0.196, 0.0765], tilt: 0 },
  jukebox: { width: 0.44, height: 0.248, at: [0, 0.93, 0.305], tilt: -0.22 },
  drums: { width: 0.3, height: 0.09, at: [0, 0.0865, -0.085], tilt: -Math.PI / 2 },
}
/** Where a tape or a cassette goes in. */
export const DECK_SLOTS: Partial<Record<ThingKind, { at: Vector; tilt: Vector }>> = {
  vcr: { at: [-0.06, 0.06, 0.17], tilt: [0, 0, 0] },
  boombox: { at: [0, 0.07, 0.1], tilt: [Math.PI / 2, 0, 0] },
}
/** The four pads of a drum machine, from above. */
export const PADS: Vector[] = [-0.15, -0.05, 0.05, 0.15].map((x) => [x, 0.086, 0.07])
export function padAt(x: number, z: number) {
  return z < 0.0 || z > 0.14 ? -1 : PADS.findIndex(([at]) => Math.abs(at - x) < 0.048)
}

/** The body of a thing that is not in a usual living room; null for the others. */
export function extraBody(thing: ArcadeThing): THREE.BufferGeometry | null {
  const { kind, color: own } = thing
  const { box, rod, ball, done } = kit()
  switch (kind) {
    case 'vcr': {
      const shell = own || '#22242b'
      box([0.4, 0.09, 0.28], shell, [0, 0.055, 0])
      box([0.402, 0.006, 0.282], '#8f97a8', [0, 0.03, 0])
      box([0.21, 0.034, 0.004], '#050608', [-0.06, 0.068, 0.14])
      box([0.09, 0.024, 0.004], '#0d2b26', [0.13, 0.068, 0.14])
      for (let i = 0; i < 5; i++)
        box([0.026, 0.012, 0.008], shade(shell, 0.12), [-0.15 + i * 0.034, 0.024, 0.142])
      for (const x of [-0.16, 0.16])
        for (const z of [-0.1, 0.1]) rod(0.012, 0.012, 0.01, '#0b0c0f', [x, 0.005, z])
      break
    }
    case 'tape':
      box([0.188, 0.024, 0.104], own || '#1b1c21', [0, 0.012, 0])
      box([0.07, 0.002, 0.034], '#3a3d48', [0, 0.0245, 0.024])
      for (const x of [-0.045, 0.045]) rod(0.016, 0.016, 0.002, '#e8e6df', [x, 0.0246, -0.012])
      break
    case 'cassette':
      box([0.102, 0.012, 0.065], own || '#d9d2c3', [0, 0.006, 0])
      box([0.06, 0.0136, 0.016], '#23252d', [0, 0.0065, 0.004])
      for (const x of [-0.021, 0.021]) rod(0.007, 0.007, 0.0146, '#f7f4ee', [x, 0.007, 0.004])
      box([0.066, 0.0145, 0.01], '#b3aa99', [0, 0.0066, 0.026])
      break
    case 'boombox': {
      const shell = own || '#b8bcc6'
      box([0.52, 0.24, 0.14], shell, [0, 0.13, 0])
      box([0.522, 0.03, 0.142], shade(shell, -0.3), [0, 0.025, 0])
      for (const side of [-1, 1]) {
        rod(0.088, 0.088, 0.012, '#15161b', [side * 0.165, 0.12, 0.072], [Math.PI / 2, 0, 0])
        rod(0.06, 0.05, 0.016, '#2c2e37', [side * 0.165, 0.12, 0.074], [Math.PI / 2, 0, 0])
        rod(0.02, 0.02, 0.022, '#8f97a8', [side * 0.165, 0.12, 0.074], [Math.PI / 2, 0, 0])
        box([0.014, 0.05, 0.014], '#2a2c34', [side * 0.23, 0.27, 0])
      }
      box([0.48, 0.016, 0.02], '#2a2c34', [0, 0.298, 0])
      box([0.12, 0.075, 0.006], '#0b0c10', [0, 0.085, 0.072])
      box([0.15, 0.07, 0.004], '#05060a', [0, 0.196, 0.072])
      for (let i = 0; i < 5; i++)
        box([0.026, 0.014, 0.02], i ? '#31343e' : '#c33a44', [-0.064 + i * 0.032, 0.256, 0.045])
      break
    }
    case 'jukebox': {
      const wood = own || '#7a2f2a'
      box([0.86, 0.92, 0.54], wood, [0, 0.5, -0.02])
      box([0.92, 0.08, 0.6], '#d9b36a', [0, 0.04, 0])
      // A round top, in slices.
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI
        const x = Math.cos(a + Math.PI / 24) * 0.38
        const y = Math.sin(a + Math.PI / 24) * 0.5
        box([0.12, 0.16, 0.54], i % 2 ? '#ffb545' : '#ff6b5c', [x, 0.98 + y, -0.02], [0, 0, a])
      }
      box([0.7, 0.42, 0.44], '#140d12', [0, 1.12, -0.03])
      box([0.62, 0.36, 0.1], '#2a1a20', [0, 0.9, 0.24], [-0.22, 0, 0])
      for (const side of [-1, 1]) {
        rod(0.036, 0.036, 0.86, '#ff7dbb', [side * 0.38, 0.54, 0.25])
        rod(0.022, 0.022, 0.86, '#ffd257', [side * 0.31, 0.54, 0.265])
      }
      box([0.5, 0.42, 0.02], '#d9b36a', [0, 0.42, 0.25])
      for (let i = 0; i < 9; i++) box([0.44, 0.012, 0.014], '#3a2016', [0, 0.25 + i * 0.043, 0.262])
      for (let i = 0; i < 10; i++)
        box([0.034, 0.02, 0.02], i % 2 ? '#f3efe4' : '#ff6b5c', [-0.18 + i * 0.04, 0.735, 0.29])
      rod(0.13, 0.13, 0.008, '#0c0c10', [0, 1.24, 0.0], [0.5, 0, 0])
      rod(0.045, 0.045, 0.01, '#ffb545', [0, 1.241, 0.001], [0.5, 0, 0])
      break
    }
    case 'counter': {
      const wood = own || '#5b3422'
      box([2.2, 0.06, 0.6], shade(wood, 0.12), [0, 1.05, 0])
      box([2.1, 1.0, 0.44], wood, [0, 0.52, -0.04])
      for (let i = 0; i < 5; i++)
        box([0.36, 0.66, 0.02], shade(wood, -0.05), [-0.84 + i * 0.42, 0.56, 0.185])
      rod(0.018, 0.018, 2.1, '#d9b36a', [0, 0.16, 0.26], [0, 0, Math.PI / 2])
      // Glasses and bottles, without a brand on any of them.
      const glass = ['#7ec8a3', '#d98a4a', '#8fb4e8', '#c96a8a']
      for (let i = 0; i < 4; i++) {
        const x = -0.86 + i * 0.12
        rod(0.034, 0.036, 0.17, glass[i], [x, 1.165, -0.17])
        rod(0.012, 0.022, 0.09, glass[i], [x, 1.29, -0.17])
      }
      for (let i = 0; i < 3; i++) rod(0.032, 0.026, 0.11, '#dfe9f2', [0.6 + i * 0.1, 1.135, -0.15])
      break
    }
    case 'stool':
      rod(0.19, 0.18, 0.07, own || '#c2403f', [0, 0.745, 0])
      rod(0.185, 0.185, 0.014, '#c9ced9', [0, 0.705, 0])
      rod(0.028, 0.028, 0.68, '#c9ced9', [0, 0.36, 0])
      rod(0.18, 0.19, 0.03, '#aab0bd', [0, 0.015, 0])
      rod(0.13, 0.13, 0.014, '#aab0bd', [0, 0.26, 0])
      break
    case 'rope': {
      const cloth = own || '#8f1f36'
      for (const side of [-1, 1]) {
        rod(0.14, 0.15, 0.03, '#d9b36a', [side * 0.66, 0.015, 0])
        rod(0.022, 0.022, 0.9, '#d9b36a', [side * 0.66, 0.46, 0])
        ball(0.042, '#e8c885', [side * 0.66, 0.94, 0])
      }
      for (let i = 0; i < 12; i++) {
        const at = (part: number) => [part * 1.28 - 0.64, 0.86 - 0.24 * (1 - (part * 2 - 1) ** 2)]
        const [x, y] = at(i / 12)
        const [x2, y2] = at((i + 1) / 12)
        rod(
          0.021,
          0.021,
          Math.hypot(x2 - x, y2 - y) + 0.012,
          i % 11 ? cloth : '#d9b36a',
          [(x + x2) / 2, (y + y2) / 2, 0],
          [0, 0, Math.atan2(y2 - y, x2 - x) - Math.PI / 2],
        )
      }
      break
    }
    case 'neon':
      box([1.4, 0.42, 0.02], own ? '#101119' : '#101119', [0, 0.21, -0.012])
      break
    case 'window': {
      const frame = own || '#e8e3d8'
      for (const side of [-1, 1]) {
        box([0.07, 1.3, 0.06], frame, [side * 0.815, 0.65, 0])
        box([1.7, 0.07, 0.06], frame, [0, 0.65 + side * 0.615, 0])
      }
      box([0.035, 1.2, 0.04], frame, [0, 0.65, 0.004])
      box([1.6, 0.035, 0.04], frame, [0, 0.74, 0.004])
      box([1.84, 0.035, 0.16], shade(frame, -0.05), [0, 0.02, 0.06])
      break
    }
    case 'guitar': {
      const wood = own || '#c9702e'
      const dark = shade(wood, -0.2)
      rod(0.17, 0.17, 0.09, wood, [0, 0.2, 0], [Math.PI / 2, 0, 0])
      rod(0.13, 0.13, 0.09, wood, [0, 0.41, 0], [Math.PI / 2, 0, 0])
      box([0.2, 0.14, 0.088], wood, [0, 0.31, 0])
      rod(0.05, 0.05, 0.004, '#1a100a', [0, 0.35, 0.046], [Math.PI / 2, 0, 0])
      rod(0.176, 0.176, 0.012, dark, [0, 0.2, 0.034], [Math.PI / 2, 0, 0])
      rod(0.136, 0.136, 0.0125, dark, [0, 0.41, 0.034], [Math.PI / 2, 0, 0])
      box([0.05, 0.46, 0.024], '#4a2c1a', [0, 0.7, 0.036])
      for (let i = 0; i < 9; i++) box([0.05, 0.004, 0.004], '#d8d4cc', [0, 0.54 + i * 0.045, 0.05])
      box([0.07, 0.12, 0.022], dark, [0, 0.97, 0.03])
      box([0.11, 0.016, 0.014], '#2a1a10', [0, 0.14, 0.05])
      for (let i = 0; i < 6; i++) {
        box([0.0016, 0.8, 0.0016], '#eef2f8', [-0.018 + i * 0.0072, 0.54, 0.056])
        ball(0.008, '#d8d4cc', [i % 2 ? 0.042 : -0.042, 0.93 + Math.floor(i / 2) * 0.036, 0.03])
      }
      break
    }
    case 'drums': {
      const shell = own || '#31343f'
      box([0.46, 0.07, 0.32], shell, [0, 0.045, 0])
      box([0.44, 0.006, 0.3], shade(shell, 0.05), [0, 0.081, 0])
      const inks = ['#ff6b5c', '#ffb545', '#5fe0b0', '#7c86ff']
      PADS.forEach(([x, , z], i) => box([0.084, 0.012, 0.1], inks[i], [x, 0.086, z]))
      for (const x of [-0.19, 0.19]) rod(0.014, 0.016, 0.014, '#c9ced9', [x, 0.09, -0.085])
      break
    }
    case 'model':
      // Until the model itself is here.
      box([0.3, 0.3, 0.3], own || '#5b6275', [0, 0.15, 0])
      break
    default:
      return null
  }
  return done()
}

/** What a sign says, written with light. */
export function neonText(text: string, color: string) {
  const { context, texture } = canvasTexture(768, 224)
  if (context) {
    context.clearRect(0, 0, 768, 224)
    fitFont(context, text, 690, 150, 40, 'italic 800')
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.lineJoin = 'round'
    context.shadowColor = color
    context.shadowBlur = 34
    context.strokeStyle = color
    context.lineWidth = 12
    context.strokeText(text, 384, 116, 700)
    context.shadowBlur = 0
    context.strokeStyle = '#fff'
    context.lineWidth = 3.5
    context.strokeText(text, 384, 116, 700)
  }
  return texture
}
