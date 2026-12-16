import { useEffect, useState, type FormEvent, type ReactNode, type SyntheticEvent } from 'react'
import {
  Button,
  loadSetupState,
  ServerFolderBrowser,
  submitSetupStep,
  type SetupState,
} from '@oneirodex/ui'

const STEP_URLS: Record<number, string> = {
  1: '/setup',
  2: '/setup/smtp',
  3: '/setup/features',
  4: '/setup/igdb',
  5: '/setup/integrations',
  6: '/setup/library',
}
const STEP_TITLES: Record<number, string> = {
  1: 'Create your admin account',
  2: 'Email (SMTP)',
  3: 'Features',
  4: 'Connect game metadata',
  5: 'Choose API connections',
  6: 'Create your first library',
}
const navigateWindow = (url: string) => window.location.assign(url)

function input(
  name: string,
  label: string,
  type = 'text',
  required = false,
  value = '',
  maxLength?: number,
): ReactNode {
  return (
    <label className="auth-pilot__field" key={name}>
      <span>{label}</span>
      <input
        name={name}
        type={type}
        defaultValue={value}
        autoComplete={type === 'password' ? 'new-password' : undefined}
        maxLength={maxLength}
        required={required}
      />
    </label>
  )
}

function checkbox(name: string, label: string, checked = true): ReactNode {
  return (
    <label className="auth-pilot__check" key={name}>
      <input name={name} type="checkbox" defaultChecked={checked} />
      <span>{label}</span>
    </label>
  )
}

/**
 * A provider key someone types or pastes ticks that provider's box. Autofill
 * fires neither event, so a browser filling a saved password into a key field
 * still never turns a service on by itself.
 */
export function tickWhenTyped(event: SyntheticEvent<HTMLFieldSetElement>, key: string): void {
  const target = event.target as HTMLInputElement | null
  if (!target || target.name !== key) return
  if ('key' in event && typeof event.key === 'string' && event.key.length !== 1) return
  const box = event.currentTarget.querySelector<HTMLInputElement>(
    `input[type="checkbox"][name="configure_${key}"]`,
  )
  if (box) box.checked = true
}

function validationMessages(cause: unknown): string[] {
  const messageFor = (field: string, value: unknown) => {
    const message = String(value || 'Invalid value')
    if (/passwords do not match/i.test(message)) return 'Passwords must match'
    if (!field || field === 'root') return message.replace(/^Value error,\s*/i, '')
    return `${field.replaceAll('_', ' ')}: ${message}`
  }
  const detail = (cause as { data?: { detail?: unknown } })?.data?.detail
  if (Array.isArray(detail)) {
    return detail.map((item) => {
      const row = item as { loc?: unknown[]; msg?: unknown }
      const field = Array.isArray(row.loc)
        ? row.loc
            .slice(1)
            .filter((part) => part !== 'root')
            .join('.')
        : 'Setup'
      return messageFor(field, row.msg)
    })
  }
  if (detail && typeof detail === 'object') {
    return Object.entries(detail as Record<string, unknown>).flatMap(([field, messages]) =>
      (Array.isArray(messages) ? messages : [messages]).map((message) =>
        messageFor(field, message),
      ),
    )
  }
  return []
}

export function SetupWizard({
  navigate = navigateWindow,
}: {
  navigate?: (url: string) => void
}): ReactNode {
  const [state, setState] = useState<SetupState | null>(null)
  const [error, setError] = useState('')
  const [details, setDetails] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [folderPath, setFolderPath] = useState('')
  const [browseOpen, setBrowseOpen] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    void loadSetupState()
      .then((result) => {
        setState(result)
        if (result.complete) navigate('/login')
        else if (result.step && STEP_URLS[result.step] !== window.location.pathname)
          navigate(STEP_URLS[result.step])
      })
      .catch(async (cause: unknown) => {
        if (controller.signal.aborted) return
        setError(cause instanceof Error ? cause.message : 'Setup could not be loaded.')
      })
    return () => controller.abort()
  }, [navigate])

  async function submit(event: FormEvent<HTMLFormElement>, skip = false) {
    event.preventDefault()
    if (!state?.step) return
    setError('')
    setDetails([])
    setBusy(true)
    const formData = new FormData(event.currentTarget)
    const values: Record<string, unknown> = { step: state.step, skip }
    for (const [key, value] of formData.entries()) values[key] = value
    for (const element of Array.from(event.currentTarget.elements)) {
      if (element instanceof HTMLInputElement && element.type === 'checkbox')
        values[element.name] = element.checked
    }
    try {
      const result = await submitSetupStep(values)
      if (result.complete) navigate(result.next_url || '/libraries')
      else if (result.next_url) navigate(result.next_url)
    } catch (cause) {
      const messages = validationMessages(cause)
      const passwordMismatch = messages.includes('Passwords must match')
      setError(
        passwordMismatch
          ? 'Passwords must match'
          : cause instanceof Error
            ? cause.message
            : 'This setup step could not be saved.',
      )
      setDetails(
        passwordMismatch
          ? messages.filter((message) => message !== 'Passwords must match')
          : messages,
      )
    } finally {
      setBusy(false)
    }
  }

  if (error && !state)
    return (
      <section className="auth-pilot__message" role="alert">
        <p>{error}</p>
        <Button variant="primary" onClick={() => window.location.reload()}>
          Reload setup
        </Button>
      </section>
    )
  if (!state)
    return (
      <p className="auth-pilot__status" role="status">
        Loading setup…
      </p>
    )
  if (state.complete || !state.step)
    return (
      <p className="auth-pilot__status" role="status">
        Setup is already complete. Opening sign in…
      </p>
    )

  const step = state.step
  const settings = state.settings || {}
  const features = (settings.features || {}) as Record<string, boolean>
  const providerKeys = (settings.provider_keys || {}) as Record<string, boolean>
  const oidc = (settings.oidc || {}) as Record<string, string | boolean>
  const progressLabels = ['Admin', 'Email', 'Features', 'Metadata', 'APIs', 'Library']

  return (
    <>
      <ol className="auth-pilot__setup-progress" aria-label="Setup progress" role="list">
        {progressLabels.map((label, index) => (
          <li key={label} aria-current={step === index + 1 ? 'step' : undefined}>
            <span className="auth-pilot__step-number">{index + 1}</span>
            <span>{label}</span>
          </li>
        ))}
      </ol>
      <img className="auth-pilot__setup-mark" src="/static/newstyle/oneirodex_mark.svg" alt="" />
      <h1 className="auth-pilot__title" id="setup-page-title">
        {STEP_TITLES[step] || 'Oneirodex setup'}
      </h1>
      <p className="auth-pilot__lede">
        {step === 3
          ? 'Everything useful is on by default. Uncheck anything you do not want.'
          : step === 4
            ? 'Optional. IGDB helps identify games and fill in metadata. You can skip it and choose other supported services in the next step.'
            : step === 5
              ? 'Optional. Add credentials for the services you want Oneirodex to use. You can skip this step and finish setup.'
              : step === 6
                ? 'Optional. Add a library now and start its first scan, or finish setup and add it later. Use a path visible inside the server, such as /storage/nes, under an allowed library location. Game files remain read-only.'
                : step === 1
                  ? 'Oneirodex initial setup — one household admin to get started.'
                  : step === 2
                    ? 'Optional — enables invites, registration mail, and password reset.'
                    : 'You can change these choices later in settings.'}
      </p>
      {step === 3 ? (
        <p className="auth-pilot__lede auth-pilot__lede--muted">
          Authentication (OIDC/SSO) stays off — enable later under Admin → Integrations if needed.
        </p>
      ) : null}
      <form
        className={`auth-pilot__form${step === 4 ? ' auth-pilot__form--igdb' : ''}${
          step === 5
            ? ' auth-pilot__form--providers'
            : step === 6
              ? ' auth-pilot__form--library'
              : step === 3
                ? ' auth-pilot__form--features'
                : ''
        }`}
        onSubmit={(event) => void submit(event)}
      >
        {step === 1 ? (
          <>
            <p className="auth-pilot__message">
              Local username and password is enough for home installs. Authentik / OIDC SSO is
              optional and can be enabled later under Admin → Integrations.
            </p>
            {state.setup_code_required ? (
              <>
                {input('setup_code', 'Setup code', 'text', true, '', 64)}
                <p className="auth-pilot__hint">
                  It proves this server is yours. Find it in the server log, for example{' '}
                  <code>{'docker logs oneirodex | grep -i "setup code"'}</code>.
                </p>
              </>
            ) : null}
            {input('username', 'Admin Username', 'text', true)}
            {input('email', 'Admin Email', 'email', true)}
            {input('password', 'Password', 'password', true)}
            {input('confirm_password', 'Confirm Password', 'password', true)}
          </>
        ) : null}
        {step === 2 ? (
          <>
            {input('smtp_server', 'SMTP server', 'text', false, String(settings.smtp_server || ''))}
            {input('smtp_port', 'SMTP port', 'number', false, String(settings.smtp_port || 587))}
            {input(
              'smtp_username',
              'SMTP username',
              'text',
              false,
              String(settings.smtp_username || ''),
            )}
            {input(
              'smtp_password',
              settings.smtp_password_configured ? 'SMTP password (saved)' : 'SMTP password',
              'password',
            )}
            {input(
              'smtp_default_sender',
              'Default sender email',
              'email',
              false,
              String(settings.smtp_default_sender || ''),
            )}
            {checkbox('smtp_use_tls', 'Use TLS', Boolean(settings.smtp_use_tls))}
            {checkbox('smtp_enabled', 'Enable email delivery', Boolean(settings.smtp_enabled))}
          </>
        ) : null}
        {step === 3 ? (
          <>
            <fieldset className="auth-pilot__feature-group">
              <legend>Library</legend>
              {checkbox(
                'enable_game_updates',
                'Game updates',
                features.enable_game_updates !== false,
              )}
              {checkbox('enable_game_extras', 'Game extras', features.enable_game_extras !== false)}
              {checkbox(
                'attract_mode_enabled',
                'Attract mode',
                features.attract_mode_enabled !== false,
              )}
            </fieldset>
            <fieldset className="auth-pilot__feature-group">
              <legend>Modules</legend>
              {checkbox(
                'enable_arr_module',
                'Arr / indexers',
                features.enable_arr_module !== false,
              )}
              {checkbox('enable_ai_assist', 'AI assist', features.enable_ai_assist !== false)}
              {checkbox(
                'enable_malware_scan',
                'Malware scanner',
                features.enable_malware_scan !== false,
              )}
            </fieldset>
            <p className="auth-pilot__message">
              Change anytime under Admin → Features. Compose/.env flags apply after restart.
            </p>
          </>
        ) : null}
        {step === 4 ? (
          <>
            <details className="auth-pilot__message">
              <summary>How do I get IGDB credentials?</summary>
              <ol>
                <li>
                  Open the{' '}
                  <a href="https://dev.twitch.tv/console" target="_blank" rel="noopener noreferrer">
                    Twitch Developer Console
                  </a>{' '}
                  and sign in.
                </li>
                <li>
                  Register an application with the Website Integration category and an OAuth
                  redirect URL of <code>http://localhost</code>.
                </li>
                <li>Copy its Client ID and create a Client Secret. Keep both private.</li>
              </ol>
              <p>IGDB is owned by Twitch. You can safely finish setup without these credentials.</p>
            </details>
            {input(
              'igdb_client_id',
              'Client ID',
              'text',
              true,
              String(settings.igdb_client_id || ''),
            )}
            {input(
              'igdb_client_secret',
              settings.igdb_secret_configured ? 'Client Secret (saved)' : 'Client Secret',
              'password',
              true,
            )}
          </>
        ) : null}
        {step === 5 ? (
          <>
            <p className="auth-pilot__message">
              Secrets are saved in the local settings database and never filled back into this form.
              Typing or pasting a key ticks its box for you. Leave a credential blank to keep an
              existing value.
            </p>
            <div className="auth-pilot__provider-grid">
              {[
                {
                  key: 'steam_web_api_key',
                  title: 'Steam Web API',
                  configure: 'Configure Steam ownership lookup',
                  help: 'https://steamcommunity.com/dev/apikey',
                  hint: 'Brings in owned games, playtime and achievements for members who link Steam.',
                },
                {
                  key: 'steamgriddb_api_key',
                  title: 'SteamGridDB',
                  configure: 'Configure game artwork lookup',
                  help: 'https://www.steamgriddb.com/profile/preferences/api',
                  hint: 'Covers, heroes and logos for games other sources miss.',
                },
                {
                  key: 'giantbomb_api_key',
                  title: 'Giant Bomb',
                  configure: 'Configure metadata lookup',
                  help: 'https://www.giantbomb.com/api/',
                  hint: 'Extra descriptions and release details.',
                },
                {
                  key: 'mobygames_api_key',
                  title: 'MobyGames',
                  configure: 'Configure metadata lookup',
                  help: 'https://www.mobygames.com/info/api/',
                  hint: 'Deep catalogue for older and obscure games.',
                },
                {
                  key: 'thegamesdb_api_key',
                  title: 'TheGamesDB',
                  configure: 'Configure metadata and artwork lookup',
                  help: 'https://api.thegamesdb.net/',
                  hint: 'Metadata and box art, strong on retro systems.',
                },
              ].map(({ key, title, configure, help, hint }) => (
                <fieldset
                  className="auth-pilot__provider"
                  key={key}
                  onPaste={(event) => tickWhenTyped(event, key)}
                  onKeyDown={(event) => tickWhenTyped(event, key)}
                >
                  <legend>{title}</legend>
                  <p className="auth-pilot__hint">
                    {hint}{' '}
                    <a href={help} target="_blank" rel="noopener noreferrer">
                      Get a key
                    </a>
                  </p>
                  {checkbox(`configure_${key}`, configure, Boolean(providerKeys[key]))}
                  {input(
                    key,
                    providerKeys[key] ? 'API key (saved)' : 'API key',
                    'password',
                    false,
                    '',
                    255,
                  )}
                </fieldset>
              ))}
              <fieldset className="auth-pilot__provider">
                <legend>HowLongToBeat</legend>
                {checkbox(
                  'enable_hltb_integration',
                  'Enable playtime estimates (no API key required)',
                  Boolean(settings.enable_hltb_integration),
                )}
              </fieldset>
              <fieldset className="auth-pilot__provider">
                <legend>OIDC / SSO</legend>
                {checkbox(
                  'configure_oidc',
                  'Save identity-provider details',
                  Boolean(oidc.issuer_url || oidc.client_id),
                )}
                <p className="auth-pilot__message">
                  The issuer must use HTTPS to protect discovery and client credentials.
                </p>
                {input(
                  'oidc_issuer_url',
                  'Issuer URL',
                  'url',
                  false,
                  String(oidc.issuer_url || ''),
                )}
                {input('oidc_client_id', 'Client ID', 'text', false, String(oidc.client_id || ''))}
                {input(
                  'oidc_client_secret',
                  oidc.secret_configured ? 'Client secret (saved)' : 'Client secret',
                  'password',
                )}
                {input(
                  'oidc_redirect_uri',
                  'Redirect URI (optional)',
                  'url',
                  false,
                  String(oidc.redirect_uri || ''),
                )}
                <details className="auth-pilot__advanced-oidc">
                  <summary>Advanced OIDC settings</summary>
                  {input(
                    'oidc_scopes',
                    'OIDC scopes',
                    'text',
                    false,
                    String(oidc.scopes || 'openid email profile'),
                  )}
                  {input(
                    'oidc_role_claim',
                    'OIDC role claim',
                    'text',
                    false,
                    String(oidc.role_claim || ''),
                  )}
                </details>
                <p className="auth-pilot__message">
                  Credentials are saved for later review; SSO stays off until an operator enables
                  OIDC after setup.
                </p>
              </fieldset>
            </div>
            <details className="auth-pilot__message">
              <summary>Other optional services</summary>
              <p>
                IGDB and email were offered in earlier steps. Keyless catalogue sources work
                automatically. LiveKit voice, *arr connections, unofficial store links, support
                integrations, and several community services use installation environment settings;
                you can review them under Admin → Integrations after setup.
              </p>
            </details>
          </>
        ) : null}
        {step === 6 ? (
          <>
            {input('library_name', 'Library name')}
            <label className="auth-pilot__field">
              <span>Platform</span>
              <select className="od-select" name="platform" defaultValue="" required>
                <option value="" disabled>
                  Choose a platform
                </option>
                {state.platforms.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="auth-pilot__field">
              <span>Server folder path</span>
              <span className="auth-pilot__path-row">
                <input
                  name="folder_path"
                  value={folderPath}
                  autoComplete="off"
                  placeholder="Click to choose a folder on the server"
                  onChange={(event) => setFolderPath(event.target.value)}
                  // A click opens the folder picker so nobody has to type a
                  // path; a path can still be typed or pasted.
                  onClick={() => setBrowseOpen(true)}
                />
                <Button type="button" onClick={() => setBrowseOpen(true)}>
                  Browse
                </Button>
              </span>
            </label>
            <ServerFolderBrowser
              open={browseOpen}
              onClose={() => setBrowseOpen(false)}
              title="Choose your games folder"
              absoluteStart={folderPath.trim() || undefined}
              onSelect={({ absolutePath }) => setFolderPath(absolutePath)}
            />
            <label className="auth-pilot__field">
              <span>Folder layout</span>
              <select className="od-select" name="scan_mode">
                <option value="folders">Games are in folders</option>
                <option value="files">Game files are in one folder</option>
              </select>
            </label>
            <label className="auth-pilot__field">
              <span>Scan depth</span>
              <select className="od-select" name="scan_depth">
                <option value="1">One folder deep</option>
                <option value="2">Two folders deep</option>
              </select>
            </label>
          </>
        ) : null}
        {error ? (
          <div className="auth-pilot__error" role="alert">
            <p>{error}</p>
            {details.length ? (
              <ul>
                {details.map((message) => (
                  <li key={message}>{message}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        <Button variant="primary" className="auth-pilot__submit" disabled={busy} type="submit">
          {busy
            ? 'Saving…'
            : step === 1
              ? 'Next Step'
              : step === 2
                ? 'Next step'
                : step === 4
                  ? 'Save IGDB and continue'
                  : step === 5
                    ? 'Save choices and continue'
                    : step === 6
                      ? 'Create library and start scan'
                      : 'Continue'}
        </Button>
        {[2, 4, 5, 6].includes(step) ? (
          <Button
            variant="secondary"
            className="auth-pilot__submit"
            disabled={busy}
            onClick={(event) => {
              const form = event.currentTarget.form
              if (form)
                void submit(
                  { preventDefault() {}, currentTarget: form } as FormEvent<HTMLFormElement>,
                  true,
                )
            }}
          >
            {step === 2
              ? 'Skip SMTP'
              : step === 4
                ? 'Skip and continue'
                : step === 5
                  ? 'Skip API setup'
                  : step === 6
                    ? 'Finish without a library'
                    : 'Skip this step'}
          </Button>
        ) : null}
      </form>
    </>
  )
}
