import { getJson } from '../api/adminApi'

/** One state chip on a folded panel's header. */
export interface PanelChip {
  text: string
  tone?: 'good' | 'warn' | 'info'
}

export interface PanelSummary {
  /** What the panel is for, shown at the right of its folded header. */
  blurb: string
  /** Current state as chips. Any failure just shows no chips. */
  load?: (signal: AbortSignal) => Promise<PanelChip[]>
}

const read = (url: string, signal: AbortSignal) => getJson(url, { signal })
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const list = (value: unknown) => (Array.isArray(value) ? value : [])
const onOff = (on: unknown, label: string): PanelChip =>
  on ? { text: `${label} on`, tone: 'good' } : { text: `${label} off` }

/**
 * The folded header of every stacked panel, keyed by panel slug (navConfig
 * panelSlug). Each loader reads the same API its panel reads, so a chip never
 * disagrees with the form behind it.
 */
export const PANEL_SUMMARIES: Record<string, PanelSummary> = {
  // Libraries › Rules
  'scan-filters': {
    blurb: 'Folders and files a scan skips before matching',
    load: async (signal) => [
      {
        text: count(
          list((await read('/api/admin/scan-filters', signal))?.filters).length,
          'filter',
        ),
      },
    ],
  },
  'file-extensions': {
    blurb: 'Which file types a scan picks up',
    load: async (signal) => [
      {
        text: count(list(await read('/api/file_types/allowed', signal)).length, 'extension'),
        tone: 'good',
      },
    ],
  },
  'scan-match-policy': {
    blurb: 'Propose-only, match thresholds, scan folders and threads',
    load: async (signal) => {
      const s = (await read('/api/admin/server-settings', signal))?.settings || {}
      const chips: PanelChip[] = [
        s.proposeOnlyScan
          ? { text: 'Propose-only on', tone: 'info' }
          : { text: 'Propose-only off' },
      ]
      if (typeof s.scanThreadCount === 'number')
        chips.push({ text: count(s.scanThreadCount, 'thread') })
      if (s.useLocalMetadata) chips.push({ text: 'Local metadata on' })
      return chips
    },
  },
  'rom-reference-sets': {
    blurb: 'No-Intro / Redump DATs for set completeness',
    load: async (signal) => {
      const sets = list((await read('/api/admin/reference-sets', signal))?.sets).length
      return [sets ? { text: count(sets, 'DAT set'), tone: 'info' } : { text: 'No DATs yet' }]
    },
  },
  // Members › Access
  invites: {
    blurb: 'Invite links and how many each member may send',
    load: async (signal) => {
      const users = list((await read('/admin/api/invites', signal))?.users)
      const unused = users.reduce((sum, u) => sum + (Number(u?.unused_invites) || 0), 0)
      return [{ text: count(unused, 'unused invite') }]
    },
  },
  whitelist: {
    blurb: 'Email addresses allowed to sign up',
    load: async (signal) => {
      const n = list((await read('/admin/api/whitelist', signal))?.entries).length
      return [{ text: n ? count(n, 'address', 'addresses') : 'Empty' }]
    },
  },
  // Members › Community
  'chat-emoji': {
    blurb: 'Custom emoji for household chat',
    load: async (signal) => {
      const d = await read('/api/admin/chat-emoji', signal)
      return [{ text: `${list(d?.emojis).length} / ${d?.max_custom ?? 20} emoji` }]
    },
  },
  'community-chat': { blurb: 'Optional Stoat / Matrix link and the voice lobby rule' },
  // Experience
  themes: {
    blurb: 'Installed theme packs, loading motif and interface switches',
    load: async (signal) => {
      const d = await read('/api/admin/themes', signal)
      return [{ text: count(list(d?.themes).length + 1, 'theme') }]
    },
  },
  announcements: {
    blurb: 'Notices on the member home page',
    load: async (signal) => {
      const n = list(
        (await read('/api/announcements?include_drafts=1', signal))?.announcements,
      ).length
      return [{ text: count(n, 'announcement') }]
    },
  },
  newsletter: {
    blurb: 'Email newsletter and its history',
    load: async (signal) => {
      const d = await read('/api/admin/newsletters', signal)
      const chips = [onOff(d?.newsletter_enabled, 'Newsletter')]
      if (d?.newsletter_enabled && !d?.smtp_ready)
        chips.push({ text: 'Mail not set up', tone: 'warn' })
      chips.push({ text: count(list(d?.newsletters).length, 'sent issue') })
      return chips
    },
  },
  // Connections › Metadata
  igdb: {
    blurb: 'Primary game metadata credentials',
    load: async (signal) => {
      const s = (await read('/api/admin/igdb/settings', signal))?.settings || {}
      return [
        s.igdb_client_id && s.secret_present
          ? { text: 'Credentials saved', tone: 'good' }
          : { text: 'Not set up', tone: 'warn' },
      ]
    },
  },
  'artwork-secondary': {
    blurb: 'SteamGridDB, Giant Bomb, Meta Quest, HLTB and image downloads',
  },
  'provider-status': {
    blurb: 'Live status of every provider',
    load: async (signal) => {
      const rows = list((await read('/api/admin/integrations/inventory', signal))?.integrations)
      const ready = rows.filter((r) => r?.configured).length
      return [{ text: `${ready} of ${rows.length} configured` }]
    },
  },
  // Connections › Downloads
  'arr-module-and-indexers': {
    blurb: 'Indexers, download clients and the challenge solver',
    load: async (signal) => {
      const [config, indexers] = await Promise.all([
        read('/api/arr/config', signal),
        read('/api/arr/indexers', signal),
      ])
      const clients = Object.keys(config || {}).filter(
        (key) => key.endsWith('_url') && String(config[key] || '').trim(),
      ).length
      return [
        { text: count(list(indexers?.indexers).length, 'indexer') },
        clients ? { text: count(clients, 'client'), tone: 'good' } : { text: 'No clients' },
      ]
    },
  },
  'quality-profiles': {
    blurb: 'Release quality rules for downloads',
    load: async (signal) => {
      const d = await read('/api/quality-profiles', signal)
      const profiles = list(d?.profiles)
      const active = profiles.find((p) => p?.id === d?.active_id)
      return [
        { text: count(profiles.length, 'profile') },
        ...(active?.name ? [{ text: `Active: ${active.name}`, tone: 'info' as const }] : []),
      ]
    },
  },
  'storage-hardlinks': {
    blurb: 'Same-volume hardlinks for completed downloads',
    load: async (signal) => {
      const d = await read('/api/storage/status', signal)
      const chips: PanelChip[] = [
        d?.allow_apply ? { text: 'Apply on', tone: 'good' } : { text: 'Preview only' },
      ]
      if (d && d.games_exists === false) chips.push({ text: 'Games path missing', tone: 'warn' })
      return chips
    },
  },
  noctiflux: {
    blurb: 'Compress discs to CHD/RVZ and unpack downloads with Noctiflux',
    load: async (signal) => {
      const d = await read('/api/admin/noctiflux', signal)
      if (!d?.settings?.enabled) return [{ text: 'Noctiflux off' }]
      const chips: PanelChip[] = [
        d.settings.ready
          ? { text: 'Noctiflux on', tone: 'good' }
          : { text: 'Needs URL and token', tone: 'warn' },
      ]
      const summary = d.summary || {}
      if (summary.active) chips.push({ text: count(summary.active, 'job'), tone: 'info' })
      if (summary.failed) chips.push({ text: `${summary.failed} failed`, tone: 'warn' })
      return chips
    },
  },
  // Connections › Mail & SSO
  smtp: {
    blurb: 'Outbound mail for invites, resets and newsletters',
    load: async (signal) => {
      const s = (await read('/api/admin/smtp/settings', signal))?.settings || {}
      if (!s.smtp_enabled) return [{ text: 'Mail off', tone: 'warn' }]
      return [
        { text: 'Mail on', tone: 'good' },
        ...(s.smtp_server ? [{ text: String(s.smtp_server) }] : []),
      ]
    },
  },
  'oidc-sso': { blurb: 'Optional single sign-on (Authentik and others)' },
  // Connections › Plugins & AI
  'plugins-exports': {
    blurb: 'Connector registry and ES-DE / Pegasus exports',
    load: async (signal) => {
      const plugins = list((await read('/api/plugins', signal))?.plugins)
      return [{ text: `${plugins.filter((p) => p?.enabled).length} of ${plugins.length} enabled` }]
    },
  },
  'ai-assist': {
    blurb: 'Ollama helpers for matching and library notes',
    load: async (signal) => {
      const d = await read('/api/ai/config', signal)
      return [
        d?.enabled ? { text: 'AI on', tone: 'good' } : { text: 'AI off' },
        ...(d?.enabled && d?.ollama_model ? [{ text: String(d.ollama_model) }] : []),
      ]
    },
  },
}
