import { act, fireEvent, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { requestRail, useRailState } from './useRailState'

const press = (init: KeyboardEventInit) => fireEvent.keyDown(document.body, init)
const labels = { key: '\\', code: 'Backslash', ctrlKey: true }
const hide = { key: '|', code: 'Backslash', ctrlKey: true, shiftKey: true }

function mockViewport(mobile: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) =>
      ({
        matches: mobile,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  )
}

beforeEach(() => {
  window.localStorage.clear()
  mockViewport(false)
})
afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

test('Ctrl+\\ switches labels and icons, and the choice is remembered', () => {
  const first = renderHook(() => useRailState())
  expect(first.result.current.railState).toBe('expanded')
  press(labels)
  expect(first.result.current.railState).toBe('collapsed')
  first.unmount()
  const second = renderHook(() => useRailState())
  expect(second.result.current.railState).toBe('collapsed')
  press(labels)
  expect(second.result.current.railState).toBe('expanded')
})

test('Ctrl+Shift+\\ hides the menu and brings back the form it had', () => {
  const { result, unmount } = renderHook(() => useRailState())
  press(labels)
  press(hide)
  expect(result.current.railState).toBe('hidden')
  unmount()

  const again = renderHook(() => useRailState())
  expect(again.result.current.railState).toBe('hidden')
  press(hide)
  expect(again.result.current.railState).toBe('collapsed')
})

test('the menu button and Ctrl+\\ both bring a hidden menu back unchanged', () => {
  const { result } = renderHook(() => useRailState())
  press(hide)
  act(() => result.current.toggle())
  expect(result.current.railState).toBe('expanded')
  press(hide)
  press(labels)
  expect(result.current.railState).toBe('expanded')
})

test('hiding the menu moves focus out of it, onto the button that restores it', () => {
  document.body.innerHTML =
    '<div class="od-rail"><a href="/x">x</a></div><button id="od-rail-toggle">menu</button>'
  document.querySelector<HTMLElement>('.od-rail a')!.focus()
  renderHook(() => useRailState())
  press(hide)
  expect(document.activeElement?.id).toBe('od-rail-toggle')
})

test('held keys, AltGr and other chords do nothing', () => {
  const { result } = renderHook(() => useRailState())
  press({ ...labels, repeat: true })
  press({ ...labels, altKey: true })
  press({ ...labels, ctrlKey: false })
  expect(result.current.railState).toBe('expanded')
})

test('a menu entry can ask for either change', () => {
  const { result } = renderHook(() => useRailState())
  act(() => requestRail('labels'))
  expect(result.current.railState).toBe('collapsed')
  act(() => requestRail('hidden'))
  expect(result.current.railState).toBe('hidden')
})

test('a phone keeps its drawer whatever was chosen on the desktop', () => {
  window.localStorage.setItem('od-rail-state', 'hidden')
  mockViewport(true)
  const { result } = renderHook(() => useRailState())
  expect(result.current.railState).toBe('expanded')
  press(hide)
  press(labels)
  expect(result.current.drawerOpen).toBe(false)
  act(() => result.current.toggle())
  expect(result.current.railState).toBe('open')
})
