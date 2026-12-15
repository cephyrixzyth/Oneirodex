import { deviceCoreForGame, deviceCores, setDeviceCore, withDeviceCore } from './deviceCores'

const game = { library_platform: 'SNES', emulator_cores: ['snes9x', 'bsnes'] }

beforeEach(() => window.localStorage.clear())

test('a device choice is kept per platform and can be cleared', () => {
  setDeviceCore('snes', 'bsnes')
  expect(deviceCores()).toEqual({ SNES: 'bsnes' })
  expect(deviceCoreForGame(game)).toBe('bsnes')
  setDeviceCore('SNES', null)
  expect(deviceCores()).toEqual({})
})

test('only a core the server offers is applied', () => {
  setDeviceCore('SNES', 'mesen-s')
  expect(deviceCoreForGame(game)).toBeNull()
  expect(withDeviceCore('/static/vendor/webretro/webretro.html?guid=g&core=snes9x', game)).toBe(
    '/static/vendor/webretro/webretro.html?guid=g&core=snes9x',
  )
})

test('rewrites the core of a WebRetro href and leaves other hrefs alone', () => {
  setDeviceCore('SNES', 'bsnes')
  expect(withDeviceCore('/static/vendor/webretro/webretro.html?guid=g&core=snes9x', game)).toBe(
    '/static/vendor/webretro/webretro.html?guid=g&core=bsnes',
  )
  expect(withDeviceCore('/play/emulatorjs?guid=g', game)).toBe('/play/emulatorjs?guid=g')
  expect(withDeviceCore(null, game)).toBeNull()
})

test('broken storage reads as no choice', () => {
  window.localStorage.setItem('od-device-cores', '[1,2]')
  expect(deviceCores()).toEqual({})
})
