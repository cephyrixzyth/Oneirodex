// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

import { invoke } from '@tauri-apps/api/core'
import {
  decideSync,
  describeSyncOutcome,
  expandSaveFolders,
  lastSynced,
  saveTemplates,
  sha256Hex,
  syncGameSaves,
  type SaveRevision,
} from './pc-saves'

const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e'

function head(revision: number, sha: string, device = 'Laptop'): SaveRevision {
  return {
    revision,
    parent_revision: revision - 1 || null,
    device_name: device,
    content_sha256: sha,
    size_bytes: 10,
    created_at: null,
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

beforeEach(() => {
  vi.mocked(invoke).mockReset()
  localStorage.clear()
})

describe('pc save sync', () => {
  it('turns manifest entries into folder templates', () => {
    expect(
      saveTemplates([
        '<winDocuments>/My Games/Title/Saves/*.sav',
        { path: '<winDocuments>/My Games/Title/Saves/slot1' },
        '<base>',
        '<home>/../etc',
        'C:/absolute',
        '<xdgData>\\Studio\\Game',
        42,
      ]),
    ).toEqual(['<xdgData>/Studio/Game', '<winDocuments>/My Games/Title/Saves'])
  })

  it('expands only templates this PC can fill', async () => {
    const resolvers = {
      home: async () => '/home/me',
      documents: async () => '/home/me/Documents',
      appData: async () => '/home/me/.config',
      localAppData: async () => '/home/me/.local/share',
      configDir: async () => '/home/me/.config',
      dataDir: async () => '/home/me/.local/share',
    }
    expect(
      await expandSaveFolders(['<home>/Game', '<storeUserId>/Game', '<base>/save'], resolvers),
    ).toEqual([{ template: '<home>/Game', path: '/home/me/Game' }])
  })

  it('decides between upload, download and conflict', () => {
    expect(decideSync(null, null, null)).toBe('nothing')
    expect(decideSync(null, null, head(1, 'a'))).toBe('download')
    expect(decideSync('a', null, null)).toBe('upload')
    expect(decideSync('a', null, head(1, 'a'))).toBe('up_to_date')
    // Changed here, nobody else saved since.
    expect(decideSync('b', { revision: 1, sha: 'a' }, head(1, 'a'))).toBe('upload')
    // Unchanged here, another device saved.
    expect(decideSync('a', { revision: 1, sha: 'a' }, head(2, 'c'))).toBe('download')
    // Both changed, or never synced and the server differs.
    expect(decideSync('b', { revision: 1, sha: 'a' }, head(2, 'c'))).toBe('conflict')
    expect(decideSync('b', null, head(1, 'c'))).toBe('conflict')
  })

  it('uploads with the parent revision and remembers it', async () => {
    const zip = new Uint8Array([1, 2, 3])
    vi.mocked(invoke).mockResolvedValue(zip.buffer)
    const sha = await sha256Hex(zip)
    const calls: { url: string; init?: RequestInit }[] = []
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init })
      if (!init?.method) return json({ head: head(1, 'old') })
      return json({ snapshot: head(2, sha, 'Desk') }, 201)
    }) as unknown as typeof fetch
    localStorage.setItem('od-pc-save-sync', JSON.stringify({ [UUID]: { revision: 1, sha: 'old' } }))
    const outcome = await syncGameSaves({
      server: { baseUrl: 'http://nas:5000/', token: 'tok', fetchImpl },
      gameUuid: UUID,
      folders: [{ template: '<home>/Game', path: '/home/me/Game' }],
      backupDir: '/data/backups',
      deviceName: 'Desk',
    })
    expect(outcome).toEqual({ kind: 'uploaded', revision: 2 })
    const post = calls[1]!
    expect(post.url).toBe(`http://nas:5000/api/games/${UUID}/pc_saves`)
    const headers = post.init?.headers as Record<string, string>
    expect(headers['X-Parent-Revision']).toBe('1')
    expect(headers['X-Force']).toBeUndefined()
    expect(lastSynced(UUID)).toEqual({ revision: 2, sha })
  })

  it('returns a conflict and keeps this PC on request', async () => {
    const zip = new Uint8Array([9])
    vi.mocked(invoke).mockResolvedValue(zip.buffer)
    let posted: Record<string, string> | null = null
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      if (!init?.method) return json({ head: head(3, 'theirs', 'Laptop') })
      posted = init.headers as Record<string, string>
      return json({ snapshot: head(4, 'mine', 'Desk') }, 201)
    }) as unknown as typeof fetch
    localStorage.setItem('od-pc-save-sync', JSON.stringify({ [UUID]: { revision: 1, sha: 'a' } }))
    const ctx = {
      server: { baseUrl: 'http://nas', token: 'tok', fetchImpl },
      gameUuid: UUID,
      folders: [{ template: '<home>/Game', path: '/home/me/Game' }],
      backupDir: '/data/backups',
      deviceName: 'Desk',
    }
    const outcome = await syncGameSaves(ctx)
    expect(outcome.kind).toBe('conflict')
    expect(describeSyncOutcome(outcome)).toMatch(/^Laptop saved this game/)
    expect(posted).toBeNull()
    expect(await syncGameSaves({ ...ctx, resolve: 'keep_local' })).toEqual({
      kind: 'uploaded',
      revision: 4,
    })
    expect(posted!['X-Force']).toBe('1')
    expect(posted!['X-Parent-Revision']).toBe('3')
  })

  it('downloads the newest saves and restores them after a backup', async () => {
    const restored = new Uint8Array([7, 7])
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === 'pc_save_pack') return restored.buffer
      return { files: 2, backups: ['/data/backups/x.zip'] }
    })
    const local = await sha256Hex(restored)
    localStorage.setItem('od-pc-save-sync', JSON.stringify({ [UUID]: { revision: 1, sha: local } }))
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.endsWith('/archive')) return new Response(new Uint8Array([5]))
      return json({ head: head(2, 'theirs', 'Steam Deck') })
    }) as unknown as typeof fetch
    const outcome = await syncGameSaves({
      server: { baseUrl: 'http://nas', token: 'tok', fetchImpl },
      gameUuid: UUID,
      folders: [{ template: '<home>/Game', path: '/home/me/Game' }],
      backupDir: '/data/backups',
      deviceName: 'Desk',
    })
    expect(outcome).toEqual({
      kind: 'downloaded',
      revision: 2,
      from: 'Steam Deck',
      files: 2,
      backups: 1,
    })
    const restoreCall = vi.mocked(invoke).mock.calls.find((call) => call[0] === 'pc_save_restore')!
    expect(restoreCall[1]).toEqual(new Uint8Array([5]))
    expect(
      JSON.parse(
        (restoreCall[2] as { headers: Record<string, string> }).headers['x-oneirodex-restore']!,
      ),
    ).toEqual({
      folders: [{ template: '<home>/Game', path: '/home/me/Game' }],
      backup_dir: '/data/backups',
    })
    expect(describeSyncOutcome(outcome)).toBe(
      'Restored 2 save files from Steam Deck. Your previous saves were backed up first.',
    )
  })

  it('treats a missing save folder as nothing to upload', async () => {
    vi.mocked(invoke).mockRejectedValue('no_saves')
    const fetchImpl = vi.fn(async () => json({ head: null })) as unknown as typeof fetch
    const outcome = await syncGameSaves({
      server: { baseUrl: 'http://nas', token: 'tok', fetchImpl },
      gameUuid: UUID,
      folders: [{ template: '<home>/Game', path: '/home/me/Game' }],
      backupDir: '/b',
      deviceName: 'Desk',
    })
    expect(outcome).toEqual({ kind: 'nothing' })
  })
})
