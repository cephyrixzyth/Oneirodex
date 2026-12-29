import { setSoundSettings, soundSettings } from '@oneirodex/ui'
import { playMenuSound, setForTheme, startMenuSounds } from './menuSounds'

const started = vi.fn()
class FakeContext {
  state = 'running'
  currentTime = 0
  destination = {}
  createOscillator() {
    return { frequency: {}, connect: (to: unknown) => to, start: started, stop: vi.fn() }
  }
  createGain() {
    const gain = {
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    }
    return { gain, connect: (to: unknown) => to }
  }
}

beforeEach(() => {
  started.mockReset()
  window.localStorage.clear()
  vi.stubGlobal('AudioContext', FakeContext)
})
afterEach(() => vi.unstubAllGlobals())

test('silent until asked for, and quiet at volume zero', () => {
  playMenuSound('select')
  expect(started).not.toHaveBeenCalled()
  setSoundSettings({ menu: 'soft' })
  playMenuSound('select')
  expect(started).toHaveBeenCalledTimes(2)
  setSoundSettings({ volume: 0 })
  playMenuSound('select')
  expect(started).toHaveBeenCalledTimes(2)
})

test('every theme has a set that suits it', () => {
  expect(setForTheme('era-crt')).toBe('arcade')
  expect(setForTheme('blackout')).toBe('glass')
  expect(setForTheme('hearth')).toBe('wood')
  expect(setForTheme('')).toBe('soft')
})

test('damaged settings read as off', () => {
  window.localStorage.setItem('od.sound', '{"menu":"loud","volume":9}')
  expect(soundSettings()).toMatchObject({ menu: 'off', gameMusic: false, volume: 0.4 })
  const stop = startMenuSounds()
  document.body.click()
  stop()
  expect(started).not.toHaveBeenCalled()
})
