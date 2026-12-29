import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button, DEFAULT_RAIL_LOGO_URL, LANGUAGES, PageStatus } from '@oneirodex/ui'
import { getJson, putJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'
import { updateRailLogoUrl } from '../hooks/useRailLogoUrl'

const API = '/api/admin/server-settings'
type Field = {
  key: string
  label: string
  type?: 'text' | 'url' | 'number' | 'language'
  help?: string
}
type ServerSettingsValues = Record<string, string | number | boolean | null>

export type ServerSettingGroupId =
  | 'server'
  | 'invites'
  | 'newsletter'
  | 'scanning'
  | 'scan-behavior'
  | 'local-metadata'
  | 'image-downloads'
  | 'hltb'
  | 'interface'
  | 'home'
  | 'game-page'

/**
 * The server-wide switches, grouped by the page that owns them. They used to
 * share one long Server settings form; now each group renders on its owning
 * page (SERVER_SETTING_HOMES), all saving through the same API.
 */
export const SERVER_SETTING_GROUPS: { id: ServerSettingGroupId; title: string; fields: Field[] }[] =
  [
    {
      id: 'server',
      title: 'Server',
      fields: [
        {
          key: 'siteUrl',
          label: 'Site URL',
          type: 'url',
          help: 'The HTTP or HTTPS base URL used for this server.',
        },
        {
          key: 'defaultLanguage',
          label: 'Default language',
          type: 'language',
          help: 'For the sign-in page and everyone who has not picked a language. Each person can change theirs in Preferences.',
        },
        {
          key: 'enableServerStatusFeature',
          label: 'Enable server info feature',
          help: 'Make administrator server diagnostics available.',
        },
        {
          key: 'enableDeleteGameOnDisk',
          label: 'Enable delete game on disk',
          help: 'Make disk deletion available in game actions. Saving this preference does not delete files.',
        },
      ],
    },
    {
      id: 'invites',
      title: 'Member invites',
      fields: [
        {
          key: 'allowUsersToInviteOthers',
          label: 'Enable user invite system',
          help: 'Allow regular users to invite new members.',
        },
      ],
    },
    {
      id: 'newsletter',
      title: 'Newsletter',
      fields: [
        {
          key: 'enableNewsletterFeature',
          label: 'Enable newsletter feature',
          help: 'Allow administrators to prepare newsletters.',
        },
      ],
    },
    {
      id: 'scanning',
      title: 'Scanning',
      fields: [
        { key: 'enableGameUpdates', label: 'Enable game updates scanning' },
        { key: 'updateFolderName', label: 'Updates folder name', type: 'text' },
        { key: 'enableGameExtras', label: 'Enable extra files scanning' },
        { key: 'extrasFolderName', label: 'Extras folder name', type: 'text' },
        {
          key: 'scanThreadCount',
          label: 'Game scan threads',
          type: 'number',
          help: 'More threads increase CPU and network use. Runtime worker caps still apply.',
        },
      ],
    },
    {
      id: 'scan-behavior',
      title: 'Scan behavior',
      fields: [
        {
          key: 'proposeOnlyScan',
          label: 'Propose-only scan mode',
          help: 'Create proposals for review instead of automatically importing matches, including high-confidence matches.',
        },
      ],
    },
    {
      id: 'local-metadata',
      title: 'Local metadata and images',
      fields: [
        {
          key: 'useLocalMetadata',
          label: 'Use local metadata on scan',
          help: 'Read saved game identification before searching for metadata.',
        },
        {
          key: 'writeLocalMetadata',
          label: 'Write metadata file on manual ID',
          help: 'Requires write permission to game folders. Saving this preference does not write files.',
        },
        {
          key: 'useLocalImages',
          label: 'Use local images',
          help: 'Prefer local artwork such as cover.jpg over downloaded images.',
        },
        {
          key: 'localMetadataFilename',
          label: 'Metadata filename',
          type: 'text',
          help: 'A .json filename stored inside each game folder.',
        },
      ],
    },
    {
      id: 'image-downloads',
      title: 'Image downloads',
      fields: [
        {
          key: 'useTurboImageDownloads',
          label: 'Multithreaded image downloads',
          help: 'When disabled, images download sequentially.',
        },
        {
          key: 'turboDownloadThreads',
          label: 'Image download threads',
          type: 'number',
          help: 'Runtime caps may reduce this configured limit.',
        },
        {
          key: 'turboDownloadBatchSize',
          label: 'Image download batch size',
          type: 'number',
          help: 'Runtime caps may reduce this configured batch size.',
        },
      ],
    },
    {
      id: 'hltb',
      title: 'HowLongToBeat',
      fields: [
        {
          key: 'enableHltbIntegration',
          label: 'Enable HLTB integration',
          help: 'Fetch completion-time estimates during scanning.',
        },
        { key: 'hltbRateLimitDelay', label: 'HLTB rate limit delay (seconds)', type: 'number' },
      ],
    },
    {
      id: 'interface',
      title: 'Interface',
      fields: [
        {
          key: 'railLogoUrl',
          label: 'Rail logo destination',
          type: 'text',
          help: 'This link applies to the admin and member rails. Enter a local path such as /discover or a full HTTP or HTTPS URL.',
        },
        { key: 'showSystemLogo', label: 'Show system logo' },
        { key: 'showHelpButton', label: 'Show help button' },
        { key: 'showVersion', label: 'Show version' },
      ],
    },
    {
      id: 'home',
      title: 'Home page',
      fields: [{ key: 'showDiscovery', label: 'Show discovery' }],
    },
    {
      id: 'game-page',
      title: 'Game page',
      fields: [
        { key: 'enableWebLinksOnDetailsPage', label: 'Show web links on details page' },
        { key: 'showFavorites', label: 'Show favorites' },
        { key: 'showTrailers', label: 'Show trailers' },
        {
          key: 'showPlayStatus',
          label: 'Enable play status tracking',
          help: 'Track unplayed, unfinished, beaten and completed games.',
        },
      ],
    },
  ]

/** Where each group lives now (rail page href). Every group has exactly one home. */
export const SERVER_SETTING_HOMES: Record<ServerSettingGroupId, string> = {
  server: '/admin/new_server_settings',
  invites: '/admin/invites',
  newsletter: '/admin/announcements',
  scanning: '/admin/edit_filters',
  // Scan / match policy has its own Propose-only switch (same column); this
  // group only renders there when that page's API is unavailable.
  'scan-behavior': '/admin/scan_match',
  'local-metadata': '/admin/edit_filters',
  'image-downloads': '/admin/igdb_settings',
  hltb: '/admin/igdb_settings',
  interface: '/admin/themes',
  home: '/admin/discovery_sections',
  'game-page': '/admin/detail_layout',
}

const ALL_FIELDS = SERVER_SETTING_GROUPS.flatMap((group) => group.fields)

/**
 * Some of the server-wide switches, with their own Save. Loads the whole
 * settings document but sends only what changed in the groups shown, so two
 * panels on one page never overwrite each other.
 */
export function ServerSettingsPanel({
  groups,
  title,
}: {
  groups: ServerSettingGroupId[]
  title?: string
}) {
  const shown = SERVER_SETTING_GROUPS.filter((group) => groups.includes(group.id))
  const fields = shown.flatMap((group) => group.fields)
  const name = title || shown.map((group) => group.title).join(' and ')
  const [draft, setDraft] = useState<ServerSettingsValues | null>(null)
  const [saved, setSaved] = useState<ServerSettingsValues | null>(null)
  const [bounds, setBounds] = useState<Record<string, any>>({})
  const [textLimits, setTextLimits] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  function accept(data: {
    settings?: Record<string, unknown>
    bounds?: Record<string, unknown>
    text_limits?: Record<string, number>
  }) {
    const settings = data.settings
    if (
      !settings ||
      !data.bounds ||
      !data.text_limits ||
      ALL_FIELDS.some(
        (field) =>
          typeof settings[field.key] !==
          (field.type === 'number' ? 'number' : field.type ? 'string' : 'boolean'),
      )
    )
      throw new Error('Server settings returned an invalid response.')
    setDraft(settings as ServerSettingsValues)
    setSaved(settings as ServerSettingsValues)
    setBounds(data.bounds)
    setTextLimits(data.text_limits)
  }
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setLoadFailed(false)
    setError('')
    getJson(API)
      .then((data) => {
        if (!cancelled) accept(data)
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadFailed(true)
          setError(errorText(err))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reload])
  const changes =
    draft && saved
      ? Object.fromEntries(
          fields
            .filter((field) => draft[field.key] !== saved[field.key])
            .map((field) => [field.key, draft[field.key]]),
        )
      : {}
  async function save(event: FormEvent) {
    event.preventDefault()
    if (loading || loadFailed || lock.current || !Object.keys(changes).length) return
    lock.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const data = await putJson(API, changes)
      accept(data)
      if ('railLogoUrl' in changes && typeof data.settings.railLogoUrl === 'string') {
        updateRailLogoUrl(data.settings.railLogoUrl)
      }
      setMessage(`${name} saved.`)
    } catch (err) {
      setError(errorText(err) || 'Could not save these settings.')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  function edit(key: string, value: string | number | boolean) {
    setDraft((current) => ({ ...current, [key]: value }))
    setMessage('')
  }
  const disabled = loading || loadFailed || busy
  const idPrefix = `server-${shown.map((group) => group.id).join('-')}`
  return (
    <section className="od-admin-panel od-server-settings-panel" aria-label={name}>
      <PageStatus loading={loading} loadingMessage={`Loading ${name}…`} error={error || null} />
      {loadFailed ? (
        <Button onClick={() => setReload((value) => value + 1)}>Retry loading {name}</Button>
      ) : null}
      {message ? (
        <PageStatus announcement="status" className="od-admin-hint">
          {message}
        </PageStatus>
      ) : null}
      {draft ? (
        <form onSubmit={save}>
          {shown.map((group) => (
            <fieldset key={group.id} className="od-admin-fieldset" disabled={disabled}>
              <legend>{group.title}</legend>
              {group.fields.map((field) => {
                const id = `${idPrefix}-${field.key}`
                const help = field.help ? `${id}-help` : undefined
                return (
                  <div key={field.key} className="od-admin-field">
                    <label htmlFor={id}>
                      {!field.type ? (
                        <input
                          id={id}
                          type="checkbox"
                          checked={Boolean(draft[field.key])}
                          onChange={(event) => edit(field.key, event.target.checked)}
                          aria-describedby={help}
                        />
                      ) : null}{' '}
                      {field.label}
                    </label>
                    {field.type === 'language' ? (
                      <select
                        id={id}
                        className="od-admin-input"
                        value={String(draft[field.key])}
                        aria-describedby={help}
                        onChange={(event) => edit(field.key, event.target.value)}
                      >
                        <option value="auto">Match each browser</option>
                        {LANGUAGES.map((language) => (
                          <optgroup key={language.code} label={language.name}>
                            {language.regions.map((region) => (
                              <option key={region.code} value={region.code}>
                                {language.name} ({region.name})
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    ) : field.type ? (
                      <input
                        id={id}
                        className="od-admin-input"
                        type={field.type}
                        required
                        maxLength={textLimits[field.key]}
                        {...bounds[field.key]}
                        value={draft[field.key]}
                        aria-describedby={help}
                        onChange={(event) =>
                          edit(
                            field.key,
                            field.type === 'number'
                              ? event.target.value === ''
                                ? ''
                                : Number(event.target.value)
                              : event.target.value,
                          )
                        }
                      />
                    ) : null}
                    {field.help ? (
                      <p id={help} className="od-admin-hint">
                        {field.help}
                      </p>
                    ) : null}
                    {field.key === 'railLogoUrl' && draft[field.key] !== DEFAULT_RAIL_LOGO_URL ? (
                      <Button type="button" onClick={() => edit(field.key, DEFAULT_RAIL_LOGO_URL)}>
                        Reset to Discovery
                      </Button>
                    ) : null}
                  </div>
                )
              })}
            </fieldset>
          ))}
          <div className="od-admin-actions-row">
            <Button
              type="submit"
              variant="primary"
              disabled={disabled || !Object.keys(changes).length}
            >
              {busy ? 'Saving…' : 'Save settings'}
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  )
}
