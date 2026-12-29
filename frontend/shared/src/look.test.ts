import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  accentInk,
  applyLook,
  captureLook,
  contrastRatio,
  prefersLessMotion,
  setAccent,
} from './look.js'

const root = document.documentElement

afterEach(() => {
  for (const { name } of Array.from(root.attributes)) root.removeAttribute(name)
  vi.unstubAllGlobals()
})

describe('look', () => {
  it('marks only what differs from the theme', () => {
    applyLook({
      text_size: 'large',
      spacing: 'standard',
      motion: 'reduced',
      menu_size: 'small',
      panel_titles: 'shown',
    })
    expect(root.dataset).toMatchObject({ textSize: 'large', motion: 'reduced', menuSize: 'small' })
    expect(root.hasAttribute('data-spacing')).toBe(false)
    expect(root.hasAttribute('data-panel-titles')).toBe(false)
    expect(root.style.getPropertyValue('--od-accent')).toBe('')
  })

  it('draws an accent with a text colour that reads on it, and gives it back', () => {
    applyLook({ accent: '#1144aa' })
    expect(root.style.getPropertyValue('--od-accent')).toBe('#1144aa')
    expect(root.style.getPropertyValue('--od-accent-contrast')).toBe('#ffffff')
    setAccent('')
    expect(root.style.getPropertyValue('--od-accent')).toBe('')
  })

  it('ignores an accent that is not a colour', () => {
    applyLook({ accent: 'red;background:url(x)' })
    expect(root.getAttribute('style')).toBeNull()
  })

  it('puts back exactly what a preview changed', () => {
    root.dataset.theme = 'signal'
    root.dataset.textSize = 'large'
    const undo = captureLook()
    applyLook({ accent: '#ffcc00', text_size: 'largest', spacing: 'roomy' })
    root.dataset.theme = 'daybreak'
    undo()
    expect(root.dataset.theme).toBe('signal')
    expect(root.dataset.textSize).toBe('large')
    expect(root.hasAttribute('data-spacing')).toBe(false)
    expect(root.style.getPropertyValue('--od-accent')).toBe('')
  })

  it('measures contrast the WCAG way', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21)
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 1)
    expect(accentInk('#ffee00')).toBe('#0b0d10')
  })

  it('asks for less motion when either the member or the device does', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    expect(prefersLessMotion()).toBe(false)
    root.dataset.motion = 'reduced'
    expect(prefersLessMotion()).toBe(true)
    root.removeAttribute('data-motion')
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    expect(prefersLessMotion()).toBe(true)
  })
})
