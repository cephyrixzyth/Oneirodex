import { describe, expect, it, vi, beforeEach } from 'vitest'

import { createAuthStore } from './auth.js'
import {
  downloadGameArchive,
  consumeLimitedDownloadBody,
  fetchDownloadStream,
  MAX_GAME_ARCHIVE_BYTES,
  kickoffDownload,
  resolveArchivePath,
  resolveExtractPath,
} from './download.js'
import { postClientHeartbeat } from './heartbeat.js'
import { createLifecycleRegistry } from './lifecycle.js'

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}))

vi.mock('./config-store.js', () => ({
  isTauriRuntime: () => true,
}))

import { invoke } from '@tauri-apps/api/core'

describe('download kickoff helper', () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset()
    vi.mocked(invoke).mockImplementation(async (command: string, args?: unknown) => {
      const typed = args as { subdir?: string } | undefined
      if (command === 'get_app_subdir') {
        return typed?.subdir === 'installs' ? '/appdata/installs' : '/appdata/downloads'
      }
      if (command === 'load_installs') {
        return { installs: {} }
      }
      return undefined
    })
  })

  it('marks a game downloaded after a successful download pipeline', async () => {
    const auth = createAuthStore()
    auth.setBaseUrl('https://example.com')
    auth.setToken('gt_prefix_secret')

    const registry = createLifecycleRegistry()
    const initiate = vi.fn().mockResolvedValue({
      download_id: 7,
      status: 'available',
      representation: 'companion_zip',
      stream_url: '/download_zip/7',
    })
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ 'content-length': '4' }),
      arrayBuffer: async () => new Uint8Array([80, 75, 3, 4]).buffer,
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([80, 75, 3, 4]))
          controller.close()
        },
      }),
    })

    const api = {
      downloads: { initiateGameDownload: initiate },
    }

    const next = await kickoffDownload(api as never, auth, registry, 'game-42', { fetchImpl })

    expect(initiate).toHaveBeenCalledWith('game-42', {
      representation: 'companion_zip',
      kind: undefined,
      versionUuid: undefined,
    })
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://example.com/download_zip/7',
      expect.objectContaining({
        redirect: 'error',
        headers: expect.objectContaining({
          Authorization: 'Bearer gt_prefix_secret',
        }),
      }),
    )
    // Bytes land in a scoped .part checkpoint, then publish to the archive path.
    const partial = expect.stringMatching(/game-42\.zip\.[0-9a-f]{64}\.part$/)
    expect(invoke).toHaveBeenCalledWith('write_file_bytes', {
      path: partial,
      bytes: expect.any(Uint8Array),
    })
    expect(invoke).toHaveBeenCalledWith('publish_archive_checkpoint', {
      path: resolveArchivePath('/appdata/downloads', 'game-42'),
      scope: expect.stringMatching(/^[0-9a-f]{64}$/),
    })
    expect(invoke).toHaveBeenCalledWith('append_file_bytes', {
      path: partial,
      bytes: expect.any(Uint8Array),
    })
    expect(next).toBe('downloaded')
    expect(registry.get('game-42')).toBe('downloaded')
  })

  it('passes version options to initiate download', async () => {
    const auth = createAuthStore()
    auth.setBaseUrl('https://example.com')
    auth.setToken('gt_prefix_secret')

    const registry = createLifecycleRegistry()
    const initiate = vi.fn().mockResolvedValue({
      download_id: 8,
      status: 'available',
      representation: 'companion_zip',
      stream_url: '/download_zip/8',
    })
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ 'content-length': '4' }),
      arrayBuffer: async () => new Uint8Array([80, 75, 3, 4]).buffer,
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([80, 75, 3, 4]))
          controller.close()
        },
      }),
    })
    const api = {
      downloads: { initiateGameDownload: initiate },
    }

    await kickoffDownload(api as never, auth, registry, 'game-99', {
      fetchImpl,
      kind: 'update',
      versionUuid: 'upd-1',
    })

    expect(initiate).toHaveBeenCalledWith('game-99', {
      representation: 'companion_zip',
      kind: 'update',
      versionUuid: 'upd-1',
    })
  })

  it('leaves lifecycle unchanged when download fails', async () => {
    const auth = createAuthStore()
    auth.setBaseUrl('https://example.com')
    auth.setToken('gt_prefix_secret')

    const registry = createLifecycleRegistry()
    const api = {
      downloads: {
        initiateGameDownload: vi.fn().mockRejectedValue(new Error('Missing scope')),
      },
    }

    await expect(kickoffDownload(api as never, auth, registry, 'game-42')).rejects.toThrow(
      'Missing scope',
    )
    expect(registry.get('game-42')).toBe('not_downloaded')
  })

  it.each(['.', '..', '../escape', 'a/b', 'a\\b', 'C:\\Windows', '', 'x'.repeat(65)])(
    'refuses game id %j before any request, download, or write',
    async (hostileId) => {
      const auth = createAuthStore()
      auth.setBaseUrl('https://example.com')
      auth.setToken('gt_prefix_secret')

      const registry = createLifecycleRegistry()
      const initiate = vi.fn()
      const fetchImpl = vi.fn()
      const api = { downloads: { initiateGameDownload: initiate } }

      await expect(
        kickoffDownload(api as never, auth, registry, hostileId, { fetchImpl }),
      ).rejects.toThrow(/Invalid game id/)
      await expect(
        downloadGameArchive(api as never, auth, hostileId, { fetchImpl }),
      ).rejects.toThrow(/Invalid game id/)

      expect(initiate).not.toHaveBeenCalled()
      expect(fetchImpl).not.toHaveBeenCalled()
      // Nothing was written, and no install record was persisted.
      const commands = vi.mocked(invoke).mock.calls.map(([command]) => command)
      expect(commands).not.toContain('write_file_bytes')
      expect(commands).not.toContain('append_file_bytes')
      expect(commands).not.toContain('save_installs')
    },
  )

  it('never resolves the installs or downloads root as a game path', () => {
    // `installs/.` is the installs root: the extract step wipes its destination.
    expect(() => resolveExtractPath('/appdata/installs', '.')).toThrow(/Invalid game id/)
    expect(() => resolveExtractPath('/appdata/installs/', '..')).toThrow(/Invalid game id/)
    expect(() => resolveArchivePath('/appdata/downloads', '..')).toThrow(/Invalid game id/)
    expect(resolveExtractPath('/appdata/installs/', 'game-42')).toBe('/appdata/installs/game-42')
  })

  it('keeps an update generation in its own archive and extract path', async () => {
    const auth = createAuthStore()
    auth.setBaseUrl('https://example.com')
    auth.setToken('gt_prefix_secret')

    const generation = 'update-11111111-1111-1111-1111-111111111111'
    const api = {
      downloads: {
        initiateGameDownload: vi.fn().mockResolvedValue({
          download_id: 9,
          status: 'available',
          representation: 'companion_zip',
          stream_url: '/download_zip/9',
        }),
      },
    }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers(),
      arrayBuffer: async () => new Uint8Array([80, 75, 3, 4]).buffer,
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([80, 75, 3, 4]))
          controller.close()
        },
      }),
    })

    const record = await downloadGameArchive(api as never, auth, 'game-42', {
      fetchImpl,
      generation,
    })

    expect(record.archivePath).toBe(`/appdata/downloads/game-42-${generation}.zip`)
    expect(record.extractPath).toBe(`/appdata/installs/game-42-${generation}`)
    expect(vi.mocked(invoke).mock.calls.map(([command]) => command)).not.toContain('save_installs')

    await expect(
      downloadGameArchive(api as never, auth, 'game-42', { fetchImpl, generation: '../x' }),
    ).rejects.toThrow(/Invalid update generation/)
  })
})

describe('archive download redirects', () => {
  function setup(redirectedTo: string | undefined, extra: Record<string, unknown> = {}) {
    vi.mocked(invoke).mockReset()
    vi.mocked(invoke).mockImplementation(async (command: string, args?: unknown) => {
      const typed = args as { subdir?: string } | undefined
      if (command === 'get_app_subdir') {
        return typed?.subdir === 'installs' ? '/appdata/installs' : '/appdata/downloads'
      }
      if (command === 'load_installs') return { installs: {} }
      return undefined
    })
    const auth = createAuthStore()
    auth.setBaseUrl('https://example.com')
    auth.setToken('gt_prefix_secret')
    const cancel = vi.fn()
    const text = vi.fn().mockResolvedValue('body')
    // A real stream: one chunk, closed only once it has been read, so an unread
    // stream is still cancellable (a closed one ignores `cancel`).
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([80, 75, 3, 4]))
      },
      pull(controller) {
        controller.close()
      },
      cancel,
    })
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      url: redirectedTo,
      headers: new Headers({ 'content-length': '4' }),
      arrayBuffer: async () => new Uint8Array([80, 75, 3, 4]).buffer,
      text,
      body,
      ...extra,
    })
    const api = {
      downloads: {
        initiateGameDownload: vi.fn().mockResolvedValue({
          download_id: 7,
          status: 'available',
          representation: 'companion_zip',
          stream_url: '/download_zip/7',
        }),
      },
    }
    return { auth, api, fetchImpl, cancel, text }
  }
  const written = () =>
    vi
      .mocked(invoke)
      .mock.calls.map(([command]) => command)
      .filter((command) =>
        ['write_file_bytes', 'append_file_bytes', 'save_installs'].includes(command),
      )

  it('stops an unknown-length response at the cumulative byte limit', async () => {
    const cancel = vi.fn()
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]))
        controller.enqueue(new Uint8Array([3, 4]))
      },
      cancel,
    })
    const onChunk = vi.fn()

    await expect(consumeLimitedDownloadBody(body, 3, onChunk)).rejects.toThrow(
      /Game archive exceeds the download size limit \(3 bytes\)/,
    )
    expect(onChunk).toHaveBeenCalledTimes(1)
    expect(cancel).toHaveBeenCalled()
  })

  it.each([undefined, 'companion_zip'])(
    'refuses non-ZIP payloads before registration (%s)',
    async (representation) => {
      const { auth, api, fetchImpl } = setup(undefined, {
        body: new Response('single raw file').body,
      })
      api.downloads.initiateGameDownload.mockResolvedValue({
        download_id: 7,
        representation,
        stream_url: '/download_zip/7',
      })
      const registry = createLifecycleRegistry()
      await expect(
        kickoffDownload(api as never, auth, registry, 'game-7', { fetchImpl }),
      ).rejects.toThrow(/ZIP/)
      expect(registry.get('game-7')).toBe('not_downloaded')
      expect(invoke).toHaveBeenCalledWith('remove_path', {
        path: expect.stringMatching(/game-7\.zip\.[0-9a-f]{64}\.part$/),
      })
      expect(invoke).not.toHaveBeenCalledWith('save_installs', expect.anything())
    },
  )

  it('rejects an oversized declared archive before truncating or writing a file', async () => {
    const { auth, api, fetchImpl, cancel } = setup(undefined, {
      headers: new Headers({ 'content-length': String(MAX_GAME_ARCHIVE_BYTES + 1) }),
    })

    await expect(
      kickoffDownload(api as never, auth, createLifecycleRegistry(), 'game-7', { fetchImpl }),
    ).rejects.toThrow(/download size limit \(100 GiB\)/)
    expect(written()).toEqual([])
    expect(cancel).toHaveBeenCalled()
  })

  it('caps and cancels oversized non-success response bodies in both download paths', async () => {
    const makeErrorBody = (cancel: ReturnType<typeof vi.fn>) =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(64 * 1024 + 1))
        },
        cancel,
      })

    const bufferedCancel = vi.fn()
    const buffered = setup(undefined, {
      ok: false,
      status: 502,
      body: makeErrorBody(bufferedCancel),
    })
    await expect(
      fetchDownloadStream(buffered.auth, '/download_zip/7', { fetchImpl: buffered.fetchImpl }),
    ).rejects.toThrow(/Download failed with HTTP 502/)
    expect(buffered.text).not.toHaveBeenCalled()
    expect(bufferedCancel).toHaveBeenCalled()

    const nativeCancel = vi.fn()
    const native = setup(undefined, { ok: false, status: 502, body: makeErrorBody(nativeCancel) })
    await expect(
      kickoffDownload(native.api as never, native.auth, createLifecycleRegistry(), 'game-7', {
        fetchImpl: native.fetchImpl,
      }),
    ).rejects.toThrow(/Download failed with HTTP 502/)
    expect(native.text).not.toHaveBeenCalled()
    expect(nativeCancel).toHaveBeenCalled()
    expect(written()).toEqual([])
  })

  it('refuses an https server that redirects the archive to plain http:// on a public host', async () => {
    const { auth, api, fetchImpl, cancel } = setup('http://cdn.example.com/game.zip')
    const registry = createLifecycleRegistry()

    await expect(
      kickoffDownload(api as never, auth, registry, 'game-7', { fetchImpl }),
    ).rejects.toThrow(/Refusing http:\/\/ download redirect to cdn\.example\.com.*tampered with/s)

    // Nothing reached the disk, the transfer was stopped, and the game is untouched.
    expect(written()).toEqual([])
    expect(cancel).toHaveBeenCalled()
    expect(registry.get('game-7')).toBe('not_downloaded')
  })

  it('checks where the download ended up before it reads any of the body, even for an error response', async () => {
    const { auth, api, fetchImpl, text } = setup('http://cdn.example.com/game.zip', { ok: false })
    await expect(
      kickoffDownload(api as never, auth, createLifecycleRegistry(), 'game-7', { fetchImpl }),
    ).rejects.toThrow(/Refusing http:\/\//)
    expect(text).not.toHaveBeenCalled()
  })

  it('accepts direct same-origin HTTPS and configured local-server archive responses', async () => {
    const { auth, api, fetchImpl } = setup('https://example.com/download_zip/7')
    const registry = createLifecycleRegistry()
    await expect(
      kickoffDownload(api as never, auth, registry, 'game-7', { fetchImpl }),
    ).resolves.toBe('downloaded')
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://example.com/download_zip/7',
      expect.objectContaining({ redirect: 'error' }),
    )

    const local = setup('http://tower.lan:5006/download_zip/7')
    local.auth.setBaseUrl('http://tower.lan:5006')
    await expect(
      kickoffDownload(local.api as never, local.auth, createLifecycleRegistry(), 'game-8', {
        fetchImpl: local.fetchImpl,
      }),
    ).resolves.toBe('downloaded')
  })

  it('accepts a response that reports no final URL (stubs and some runtimes)', async () => {
    const { auth, api, fetchImpl } = setup(undefined)
    await expect(
      kickoffDownload(api as never, auth, createLifecycleRegistry(), 'game-7', { fetchImpl }),
    ).resolves.toBe('downloaded')
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://example.com/download_zip/7',
      expect.objectContaining({ redirect: 'error' }),
    )
    const empty = setup('')
    await expect(
      kickoffDownload(empty.api as never, empty.auth, createLifecycleRegistry(), 'game-8', {
        fetchImpl: empty.fetchImpl,
      }),
    ).resolves.toBe('downloaded')
  })

  it('applies the same check to the buffered download used outside the desktop app', async () => {
    const { auth, fetchImpl } = setup('http://cdn.example.com/game.zip')
    await expect(fetchDownloadStream(auth, '/download_zip/7', { fetchImpl })).rejects.toThrow(
      /Refusing http:\/\/ download redirect/,
    )
    const ok = setup('https://example.com/download_zip/7')
    await expect(
      fetchDownloadStream(ok.auth, '/download_zip/7', { fetchImpl: ok.fetchImpl }),
    ).resolves.toBeInstanceOf(ArrayBuffer)
    expect(ok.fetchImpl).toHaveBeenCalledWith(
      'https://example.com/download_zip/7',
      expect.objectContaining({ redirect: 'error' }),
    )
  })

  it('still refuses when the stub response has no body to cancel', async () => {
    const { auth, api, fetchImpl } = setup('http://cdn.example.com/game.zip', { body: null })
    await expect(
      kickoffDownload(api as never, auth, createLifecycleRegistry(), 'game-7', { fetchImpl }),
    ).rejects.toThrow(/Refusing http:\/\//)
  })
})

/**
 * Heartbeat goes through @oneirodex/api-client, whose requester reads
 * `headers.get('content-type')` and `text()` — so the fake has to be shaped
 * like a real Response, not just `{ ok, json }`.
 */
function jsonResponse(body: unknown) {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    text: async () => JSON.stringify(body),
    json: async () => body,
  }
}

describe('client heartbeat helper', () => {
  it('posts heartbeat payload with bearer auth', async () => {
    const auth = createAuthStore()
    auth.setBaseUrl('https://example.com')
    auth.setToken('gt_prefix_secret')

    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ commands: [] }))
    await postClientHeartbeat(auth, {
      deviceId: 'device-1',
      deviceName: 'Test Desktop',
      clientVersion: '0.1.0',
      fetchImpl,
    })

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://example.com/api/client/heartbeat')
    expect(init.method).toBe('POST')
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer gt_prefix_secret')
  })

  it('parses open_path commands that carry an absolute path', async () => {
    const auth = createAuthStore()
    auth.setBaseUrl('https://example.com')
    auth.setToken('gt_prefix_secret')

    const fetchImpl = vi.fn().mockResolvedValue(
      jsonResponse({
        commands: [
          {
            id: 'cmd-1',
            action: 'open_path',
            path: 'Z:\\games\\UnmatchedTitle',
            game_uuid: '',
          },
          {
            id: 'cmd-skip',
            action: 'open_path',
            game_uuid: 'game-1',
          },
        ],
      }),
    )
    const commands = await postClientHeartbeat(auth, {
      deviceId: 'device-1',
      fetchImpl,
    })
    expect(commands).toEqual([
      {
        id: 'cmd-1',
        game_uuid: '',
        action: 'open_path',
        path: 'Z:\\games\\UnmatchedTitle',
        select: true,
        created_at: undefined,
      },
    ])
  })
})

describe('published package digests', () => {
  const digest = 'ab'.repeat(32)

  function setup(checkpointSha: string) {
    vi.mocked(invoke).mockReset()
    vi.mocked(invoke).mockImplementation(async (command: string, args?: unknown) => {
      const typed = args as { subdir?: string } | undefined
      if (command === 'get_app_subdir')
        return typed?.subdir === 'installs' ? '/appdata/installs' : '/appdata/downloads'
      if (command === 'load_installs') return { installs: {} }
      if (command === 'archive_checkpoint') return { size: 4, sha256: checkpointSha }
      return undefined
    })
    const auth = createAuthStore()
    auth.setBaseUrl('https://example.com')
    auth.setToken('gt_prefix_secret')
    const api = {
      downloads: {
        initiateGameDownload: vi.fn().mockResolvedValue({
          download_id: 9,
          status: 'available',
          stream_url: '/download_zip/9',
        }),
      },
    }
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      url: 'https://example.com/download_zip/9',
      headers: new Headers({
        'content-length': '4',
        'x-oneirodex-package-sha256': digest.toUpperCase(),
      }),
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([80, 75, 3, 4]))
          controller.close()
        },
      }),
    })
    return { auth, api, fetchImpl }
  }

  it('promotes a package whose bytes match the published SHA-256', async () => {
    const { auth, api, fetchImpl } = setup(digest)
    await downloadGameArchive(api as never, auth, 'game-7', { fetchImpl })
    expect(invoke).toHaveBeenCalledWith('archive_checkpoint', {
      path: expect.stringContaining('game-7.zip'),
      verify: true,
    })
    expect(invoke).not.toHaveBeenCalledWith('remove_path', expect.anything())
  })

  it('refuses and removes a package that does not match', async () => {
    const { auth, api, fetchImpl } = setup('cd'.repeat(32))
    await expect(downloadGameArchive(api as never, auth, 'game-7', { fetchImpl })).rejects.toThrow(
      'Downloaded package does not match its published SHA-256',
    )
    expect(invoke).toHaveBeenCalledWith('remove_path', {
      path: expect.stringContaining('game-7.zip'),
    })
    expect(invoke).not.toHaveBeenCalledWith('publish_archive_checkpoint', expect.anything())
    expect(invoke).not.toHaveBeenCalledWith('save_installs', expect.anything())
  })
})
