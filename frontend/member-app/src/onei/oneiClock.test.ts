import { expect, test } from 'vitest'
import { currentScene } from './oneiClock'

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
  expect(currentScene(night, memory(), 99).scene.night).toBe(24)
  expect(currentScene(night, memory(), -3).scene.night).toBe(0)
})

test('without the server, the browser counts its own nights', () => {
  expect(currentScene(new Date(2026, 11, 14, 22, 0), memory(), null).scene.night).toBe(0)
})
