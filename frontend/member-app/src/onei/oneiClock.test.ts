import { expect, test } from 'vitest'
import { currentScene, weatherFor } from './oneiClock'

const memory = () => {
  const store = new Map<string, string>()
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  }
}

test('the household night from the server wins over this browser', () => {
  const night = new Date(2026, 11, 14, 22, 0)
  expect(currentScene(night, memory(), 18).scene.night).toBe(18)
  expect(currentScene(night, memory(), 9999).scene).toMatchObject({ night: 24 })
  expect(currentScene(night, memory(), -3).scene.night).toBe(0)
})

test('without the server, the browser counts its own nights', () => {
  expect(currentScene(new Date(2026, 11, 14, 22, 0), memory(), null).scene.night).toBe(0)
})

test('weather is shared for the day, snow only in winter, and follows the caption', () => {
  const evening = new Date(2026, 6, 3, 22, 0)
  expect(weatherFor(evening)).toBe(weatherFor(new Date(2026, 6, 3, 23, 30)))
  for (let day = 1; day <= 120; day += 1) {
    expect(weatherFor(new Date(2026, 5, day, 22, 0))).not.toBe('snow')
  }
  const kinds = new Set(
    Array.from({ length: 120 }, (_, i) => weatherFor(new Date(2026, 11, 1 + i, 22, 0))),
  )
  expect(kinds).toEqual(new Set(['clear', 'rain', 'fog', 'snow']))
  expect(weatherFor(evening, 'Fog on the water.')).toBe('fog')
})
