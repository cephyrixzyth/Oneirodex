// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import { invoke } from '@tauri-apps/api/core'
import { applyPadLayout, buildAmgp, fetchPadMapping, qtKeyCode } from './gamepad-profile'

const G = '0f8fad5b-d9cb-469f-a165-70867728950e'

beforeEach(() => {
  vi.mocked(invoke).mockReset()
  localStorage.clear()
})

describe('gamepad layouts', () => {
  it('maps key names to Qt codes', () => {
    expect(qtKeyCode('Up')).toBe(0x01000013)
    expect(qtKeyCode('Z')).toBe(0x5a)
    expect(qtKeyCode('7')).toBe(0x37)
    expect(qtKeyCode('F12')).toBe(0x0100003b)
    expect(qtKeyCode('Space')).toBe(0x20)
    expect(qtKeyCode('Hyper')).toBeNull()
  })

  it('writes an AntiMicroX profile with sticks, d-pad, triggers and buttons', () => {
    const xml = buildAmgp({ a: 'Z', start: 'Enter', dpad_up: 'Up', ls_left: 'A', rt: 'Shift' })!
    expect(xml).toContain('<gamecontroller configversion="19"')
    expect(xml).toMatch(/<stick index="1">\s*<stickbutton index="7">[\s\S]*?<code>0x41<\/code>/)
    expect(xml).toMatch(/<dpadbutton index="1">[\s\S]*?<code>0x1000013<\/code>/)
    expect(xml).toMatch(/<trigger index="6">[\s\S]*?<code>0x1000020<\/code>/)
    expect(xml).toMatch(/<button index="1">[\s\S]*?<code>0x5a<\/code>/)
    expect(xml).toMatch(/<button index="7">[\s\S]*?<code>0x1000004<\/code>/)
    expect(buildAmgp({})).toBeNull()
  })

  it('fetches the layout and falls back to the cached copy offline', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ profile: { mapping: { a: 'Z' } } }), { status: 200 }),
    ) as unknown as typeof fetch
    expect(await fetchPadMapping('http://nas', 'tok', G, fetchImpl)).toEqual({ a: 'Z' })
    const offline = vi.fn(async () => {
      throw new TypeError('offline')
    }) as unknown as typeof fetch
    expect(await fetchPadMapping('http://nas', 'tok', G, offline)).toEqual({ a: 'Z' })
    expect(await fetchPadMapping(null, null, G)).toEqual({ a: 'Z' })
  })

  it('loads a layout, then unloads it for a game without one', async () => {
    vi.mocked(invoke).mockResolvedValue({
      mapper: '/usr/bin/antimicrox',
      profile_path: 'x',
      loaded: true,
    })
    expect(await applyPadLayout(G, { a: 'Z' })).toBe('Controller layout loaded in AntiMicroX.')
    expect(vi.mocked(invoke).mock.calls[0]?.[1]).toMatchObject({ gameUuid: G })
    expect(await applyPadLayout('other', null)).toBeNull()
    expect(vi.mocked(invoke).mock.calls[1]?.[1]).toEqual({ gameUuid: 'other', xml: null })
    // Nothing loaded any more: a third game without a layout calls nothing.
    expect(await applyPadLayout('third', null)).toBeNull()
    expect(invoke).toHaveBeenCalledTimes(2)
  })

  it('says when AntiMicroX is missing', async () => {
    vi.mocked(invoke).mockResolvedValue({ mapper: null, profile_path: null, loaded: false })
    expect(await applyPadLayout(G, { a: 'Z' })).toMatch(/AntiMicroX is not installed/)
  })
})
