// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('./config-store.js', () => ({ isTauriRuntime: () => true }))

import { invoke } from '@tauri-apps/api/core'
import { bindServersPanel, listServers, removeServer, saveServer, serverLabel } from './servers'

const secrets = new Map<string, string>()

beforeEach(() => {
  localStorage.clear()
  secrets.clear()
  vi.mocked(invoke).mockReset()
  vi.mocked(invoke).mockImplementation(async (cmd: string, args?: Record<string, unknown>) => {
    const account = String(args?.account)
    if (cmd === 'secure_store_set') secrets.set(account, String(args?.secret))
    if (cmd === 'secure_store_get') return secrets.get(account) ?? null
    if (cmd === 'secure_store_delete') secrets.delete(account)
    return undefined
  })
})

function panel() {
  document.body.innerHTML = `
    <select id="server-select"></select>
    <button id="server-switch"></button>
    <button id="server-save"></button>
    <button id="server-remove"></button>
    <p id="server-status"></p>`
  return document.body
}

describe('saved servers', () => {
  it('keeps one entry per URL with its token in the credential store', async () => {
    const home = await saveServer('https://home.example', 'tok-1')
    await saveServer('https://home.example', 'tok-2', 'Home')
    await saveServer('http://192.168.1.5:5000', 'tok-3')
    expect(listServers().map((s) => s.name)).toEqual(['Home', '192.168.1.5:5000'])
    expect(secrets.get(`server_token:${home.id}`)).toBe('tok-2')
    expect(localStorage.getItem('od-saved-servers')).not.toContain('tok-')
    await removeServer(home.id)
    expect(listServers()).toHaveLength(1)
    expect(secrets.has(`server_token:${home.id}`)).toBe(false)
    expect(serverLabel('not a url')).toBe('not a url')
  })

  it('saves the current server and switches with its stored token', async () => {
    const connect = vi.fn()
    let current = { baseUrl: 'https://home.example', token: 'tok-home' }
    const root = panel()
    bindServersPanel(root, { current: () => current, connect })
    const select = root.querySelector<HTMLSelectElement>('#server-select')!
    expect(select.disabled).toBe(true)

    root.querySelector<HTMLButtonElement>('#server-save')!.click()
    await vi.waitFor(() => expect(listServers()).toHaveLength(1))
    current = { baseUrl: 'https://friend.example', token: 'tok-friend' }
    root.querySelector<HTMLButtonElement>('#server-save')!.click()
    await vi.waitFor(() => expect(select.options).toHaveLength(2))

    select.value = listServers()[0]!.id
    root.querySelector<HTMLButtonElement>('#server-switch')!.click()
    await vi.waitFor(() => expect(connect).toHaveBeenCalledWith('https://home.example', 'tok-home'))
  })
})
