/**
 * Several Oneirodex servers in one companion (harvest: multi-server).
 *
 * A household with a server at home and one at a friend's or a holiday house
 * keeps both here. Each saved server has its URL in local storage and its
 * token in the OS credential store under its own account, so switching never
 * puts a token in plain files. Switching fills the connection form and
 * connects through the normal flow, which re-verifies the account. Installed
 * games stay on disk; each server's library shows its own.
 */
import { invoke } from '@tauri-apps/api/core'

import { isTauriRuntime } from './config-store.js'

export interface SavedServer {
  id: string
  name: string
  baseUrl: string
}

const STORE_KEY = 'od-saved-servers'
const MAX_SERVERS = 12

function tokenAccount(id: string): string {
  return `server_token:${id}`
}

export function listServers(): SavedServer[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORE_KEY) || '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (row): row is SavedServer =>
        Boolean(row) &&
        typeof row.id === 'string' &&
        typeof row.name === 'string' &&
        typeof row.baseUrl === 'string',
    )
  } catch {
    return []
  }
}

function writeServers(servers: SavedServer[]): void {
  localStorage.setItem(STORE_KEY, JSON.stringify(servers))
}

/** Short default name for a server URL: its host. */
export function serverLabel(baseUrl: string): string {
  try {
    return new URL(baseUrl).host
  } catch {
    return baseUrl
  }
}

/** Save (or refresh) a server and its token; one entry per URL. */
export async function saveServer(
  baseUrl: string,
  token: string,
  name?: string,
): Promise<SavedServer> {
  const servers = listServers()
  let entry = servers.find((row) => row.baseUrl === baseUrl)
  if (!entry) {
    if (servers.length >= MAX_SERVERS) {
      throw new Error(`Up to ${MAX_SERVERS} servers can be saved. Remove one first.`)
    }
    entry = { id: crypto.randomUUID(), name: '', baseUrl }
    servers.push(entry)
  }
  entry.name = (name || entry.name || serverLabel(baseUrl)).trim().slice(0, 60)
  if (isTauriRuntime()) {
    await invoke('secure_store_set', { account: tokenAccount(entry.id), secret: token })
  }
  writeServers(servers)
  return entry
}

export async function serverToken(id: string): Promise<string | null> {
  if (!isTauriRuntime()) return null
  return (await invoke<string | null>('secure_store_get', { account: tokenAccount(id) })) ?? null
}

export async function removeServer(id: string): Promise<void> {
  writeServers(listServers().filter((row) => row.id !== id))
  if (isTauriRuntime()) {
    await invoke('secure_store_delete', { account: tokenAccount(id) }).catch(() => undefined)
  }
}

export interface ServersPanelOptions {
  current: () => { baseUrl: string; token: string }
  /** Fill the connection form and connect. */
  connect: (baseUrl: string, token: string) => void
}

/** Saved-servers row under the connection form. */
export function bindServersPanel(root: HTMLElement, options: ServersPanelOptions): () => void {
  const select = root.querySelector<HTMLSelectElement>('#server-select')
  const switchBtn = root.querySelector<HTMLButtonElement>('#server-switch')
  const saveBtn = root.querySelector<HTMLButtonElement>('#server-save')
  const removeBtn = root.querySelector<HTMLButtonElement>('#server-remove')
  const status = root.querySelector<HTMLElement>('#server-status')
  if (!select || !switchBtn || !saveBtn || !removeBtn || !status) return () => {}
  // Window tests mount the app on stand-in elements; the server list needs a real select.
  if (typeof select.replaceChildren !== 'function') return () => {}

  const say = (text: string, tone: 'info' | 'error' | 'success' = 'info') => {
    status.textContent = text
    status.dataset.tone = tone
  }

  const render = () => {
    const servers = listServers()
    const currentUrl = options.current().baseUrl
    select.replaceChildren(
      ...servers.map((row) => {
        const option = document.createElement('option')
        option.value = row.id
        option.textContent =
          row.name === serverLabel(row.baseUrl)
            ? row.name
            : `${row.name} (${serverLabel(row.baseUrl)})`
        option.selected = row.baseUrl === currentUrl
        return option
      }),
    )
    const empty = servers.length === 0
    select.disabled = empty
    switchBtn.disabled = empty
    removeBtn.disabled = empty
  }

  const onSave = async () => {
    const { baseUrl, token } = options.current()
    if (!baseUrl || !token) {
      say('Connect to a server first, then save it.', 'error')
      return
    }
    try {
      const entry = await saveServer(baseUrl, token)
      render()
      say(`Saved ${entry.name}.`, 'success')
    } catch (error) {
      say(error instanceof Error ? error.message : String(error), 'error')
    }
  }

  const onSwitch = async () => {
    const entry = listServers().find((row) => row.id === select.value)
    if (!entry) return
    const token = await serverToken(entry.id).catch(() => null)
    if (!token) {
      say(`No saved token for ${entry.name}. Enter it and Connect, then save again.`, 'error')
      return
    }
    say(`Switching to ${entry.name}…`)
    options.connect(entry.baseUrl, token)
  }

  const onRemove = async () => {
    const entry = listServers().find((row) => row.id === select.value)
    if (!entry) return
    await removeServer(entry.id)
    render()
    say(`Removed ${entry.name} from this list. Its games stay installed.`, 'success')
  }

  const save = () => void onSave()
  const swap = () => void onSwitch()
  const remove = () => void onRemove()
  saveBtn.addEventListener('click', save)
  switchBtn.addEventListener('click', swap)
  removeBtn.addEventListener('click', remove)
  render()
  return () => {
    saveBtn.removeEventListener('click', save)
    switchBtn.removeEventListener('click', swap)
    removeBtn.removeEventListener('click', remove)
  }
}
