import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyThemeAuto,
  readThemeAuto,
  resolveThemeAuto,
  saveThemeAuto,
  seasonOn,
  THEME_AUTO_DEFAULTS,
  type ThemeAutoConfig,
} from '@oneirodex/ui'
import { ThemeAutoFields } from '../../shared/src/ThemeAutoFields'

const at = (month: number, day: number, hour = 12, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute)
const config = (part: Partial<ThemeAutoConfig>): ThemeAutoConfig => ({
  ...THEME_AUTO_DEFAULTS,
  ...part,
})
const root = document.documentElement

beforeEach(() => {
  root.dataset.themeOwner = '7'
  root.dataset.themeSaved = 'afterglow'
  root.dataset.theme = 'afterglow'
})
afterEach(() => {
  vi.useRealTimers()
  localStorage.clear()
  document.cookie = 'od_theme_now=; Path=/; Max-Age=0'
  document.head.querySelectorAll('link').forEach((link) => link.remove())
  for (const key of ['theme', 'themeOwner', 'themeSaved', 'era']) delete root.dataset[key]
})

describe('which theme applies', () => {
  it('follows the device setting', () => {
    const device = config({ mode: 'device' })
    expect(resolveThemeAuto(device, at(5, 1), false)?.slug).toBe('daybreak')
    expect(resolveThemeAuto(device, at(5, 1), true)?.slug).toBe('default')
  })

  it('follows the clock, also when the day starts after the night does', () => {
    const clock = config({ mode: 'clock' })
    expect(resolveThemeAuto(clock, at(5, 1, 7, 0), true)?.slug).toBe('daybreak')
    expect(resolveThemeAuto(clock, at(5, 1, 6, 59), true)?.slug).toBe('default')
    expect(resolveThemeAuto(clock, at(5, 1, 19, 0), true)?.slug).toBe('default')
    const late = config({ mode: 'clock', dayStart: '20:00', nightStart: '04:00' })
    expect(resolveThemeAuto(late, at(5, 1, 23), true)?.slug).toBe('daybreak')
    expect(resolveThemeAuto(late, at(5, 1, 12), true)?.slug).toBe('default')
  })

  it('puts a season first and otherwise leaves the saved theme alone', () => {
    const seasons = { winter: { slug: 'hearth', era: '' } }
    expect(resolveThemeAuto(config({ mode: 'clock', seasons }), at(12, 24), true)?.slug).toBe(
      'hearth',
    )
    expect(resolveThemeAuto(config({ seasons }), at(5, 1), true)).toBeNull()
  })

  it('knows the edges of both seasons', () => {
    expect([at(9, 30), at(10, 1), at(11, 1), at(11, 2)].map(seasonOn)).toEqual([
      null,
      'autumn',
      'autumn',
      null,
    ])
    expect([at(11, 30), at(12, 1), at(1, 6), at(1, 7)].map(seasonOn)).toEqual([
      null,
      'winter',
      'winter',
      null,
    ])
  })
})

it('swaps the sheets in place and tells the server through the cookie', () => {
  vi.useFakeTimers({ now: at(12, 24) })
  saveThemeAuto(config({ seasons: { winter: { slug: 'hearth', era: 'wood_den_80s' } } }))
  document.head.insertAdjacentHTML(
    'beforeend',
    '<link rel="stylesheet" href="/static/library/themes/afterglow/css/base.css?v=1">',
  )
  applyThemeAuto()
  expect(root.dataset.theme).toBe('hearth')
  expect(root.dataset.era).toBe('wood_den_80s')
  expect(document.cookie).toContain('od_theme_now=7.hearth')
  const [old, next] = document.head.querySelectorAll('link')
  expect(next.href).toContain('/library/themes/hearth/css/base.css')
  next.dispatchEvent(new Event('load'))
  expect(old.isConnected).toBe(false)
})

it('keeps one member’s setting away from the next one on a shared browser', () => {
  saveThemeAuto(config({ mode: 'device' }))
  root.dataset.themeOwner = '8'
  expect(readThemeAuto().mode).toBe('off')
})

it('ignores a stored setting it cannot read', () => {
  localStorage.setItem('od.theme.auto.7', '{"mode":"clock","day":{"slug":"../x"},"dayStart":"99"}')
  expect(readThemeAuto()).toMatchObject({ day: { slug: 'daybreak' }, dayStart: '07:00' })
})

it('offers times only for the clock and remembers each theme’s room', () => {
  let latest = THEME_AUTO_DEFAULTS
  function Harness() {
    const [value, setValue] = useState(latest)
    latest = value
    return (
      <ThemeAutoFields
        value={value}
        onChange={setValue}
        themes={[
          { slug: 'default', name: 'Oneirodex', era: 'a' },
          { slug: 'daybreak', name: 'Daybreak Loft', era: 'b' },
          { slug: 'hearth', name: 'Winter Hearth', era: 'c', season: 'winter' },
        ]}
      />
    )
  }
  render(<Harness />)
  expect(screen.queryByLabelText('Day theme')).toBeNull()
  const mode = screen.getByLabelText('Switch between a day and a night theme')
  fireEvent.change(mode, { target: { value: 'device' } })
  expect(screen.queryByLabelText('Day starts')).toBeNull()
  fireEvent.change(mode, { target: { value: 'clock' } })
  fireEvent.change(screen.getByLabelText('Day starts'), { target: { value: '08:30' } })
  fireEvent.click(screen.getByRole('checkbox'))
  expect(latest).toMatchObject({
    mode: 'clock',
    day: { slug: 'daybreak', era: 'b' },
    dayStart: '08:30',
    seasons: { winter: { slug: 'hearth', era: 'c' } },
  })
})
