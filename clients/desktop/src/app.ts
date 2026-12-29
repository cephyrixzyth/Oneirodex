import {
  createAuthStore,
  describeTokenPaste,
  isOneirodexToken,
  normalizeBaseUrl,
  normalizeOneirodexToken,
} from './auth.js'
import { createDesktopApi, DesktopTransportError } from './api.js'
import { escapeHtml } from './html.js'
import { kickoffDownload, pickDownloadVersion } from './download.js'
import { cancelInstallArchive, kickoffInstall } from './install.js'
import { loadInstallsFromDisk } from './install-store.js'
import { readInstalledShelf } from './installed-shelf.js'
import { canLaunchGame, kickoffLaunch, stopAllLaunchWatchers } from './launch.js'
import { launchProfileBinding } from './launch-profile.js'
import { launchRecovery } from './launch-recovery.js'
import { confirmLinkLaunch, startLaunchLinks } from './launch-links.js'
import { kickoffUninstall, kickoffUpdate } from './uninstall.js'
import { promptForUninstall, type UninstallChoice } from './uninstall-dialog.js'
import { registerSideload } from './sideload.js'
import { bindSteamShortcutsPanel, fetchServerImage } from './steam-shortcuts.js'
import { bindPairingPanel } from './pairing.js'
import { bindStreamAppsPanel } from './stream-apps.js'
import {
  currentPortOs,
  fetchPortGameUuids,
  fetchPortOffers,
  installablePort,
  installPort,
  loadPortInstalls,
  portLaunchRecord,
  removePort,
  romHandoffHint,
  type PortInstall,
} from './ports.js'
import { installRelativeSavePaths } from './save-retention.js'
import { fetchServerPatchedRom, kickoffApplyPatch, stagePatchFile } from './apply_patch.js'
import {
  fetchModsSummaryGameUuids,
  kickoffApplyModPack,
  modApplyBlockedReason,
  modApplyUiHint,
} from './apply_mods.js'
import { getOrCreateDeviceId, startClientHeartbeat, type HeartbeatScheduler } from './heartbeat.js'
import { getInstallsDir } from './download.js'
import { revealPathInOs } from './open-path.js'
import { expandSavePath, hasSavePlaceholder, tauriResolvers } from './save-paths.js'
import {
  fetchLibraryPreview,
  classifyConnectionError,
  isConnectionUnavailable,
  formatDesktopApiError,
  formatKeychainError,
  logCompanion,
  mergeUpdateSignalsFromLibrary,
  shapeInvalidConnectionResult,
  validateConnection,
} from './connect.js'
import { isTauriRuntime, loadStoredConfig, saveStoredConfig } from './config-store.js'
import { openFullLibraryWindow } from './library-window.js'
import { openSocialCompanionWindow } from './social-window.js'
import { keychainAdapter } from './keychain.js'
import {
  formatTrustedShares,
  loadTrustedShares,
  parseTrustedShares,
  saveTrustedShares,
} from './trusted-shares.js'
import {
  installedOfflineGames,
  clearOfflineInstalledShelf,
  loadOfflineInstalledShelf,
  saveOfflineInstalledShelf,
  type OfflineShelfGame,
} from './offline-shelf.js'
import { checkServerUrl } from './transport-policy.js'
import { applyPadLayout, fetchPadMapping } from './gamepad-profile.js'
import { bindServersPanel, listServers, removeServer } from './servers.js'
import {
  checkGame,
  clearLeftovers,
  describeFindings,
  explainFailedStart,
  listLeftovers,
} from './check-up.js'
import { showCheckResult, showCleanUp } from './check-up-dialog.js'
import {
  describeRedistReport,
  forgetRedists,
  pendingRedists,
  runPendingRedists,
  scanRedists,
} from './redist.js'
import {
  describeSyncOutcome,
  expandSaveFolders,
  saveTemplates,
  syncGameSaves,
  type SaveRevision,
} from './pc-saves.js'
import {
  hydrateLifecycleRegistry,
  pullLifecycleRegistryFromServer,
  syncLifecycleRegistryToServer,
  type LifecycleRegistry,
} from './lifecycle-store.js'
import { canPerformAction, type GameLifecycleState, type LifecycleAction } from './lifecycle.js'
import {
  connectionModeLabel,
  friendsOpenBlockedReason,
  friendsOpenStatus,
  isActionBlockedOffline,
  offlineBlockReason,
  resolveFriendsBaseUrl,
  type ConnectionMode,
} from './connection-ux.js'
import type { SearchResultItem } from '@oneirodex/api-client'
let auth = createAuthStore()
let connectionEpoch = 0
let profileWrites: Promise<void> = Promise.resolve()
function queueProfileWrite(write: () => Promise<void>): Promise<void> {
  const pending = profileWrites.catch(() => undefined).then(write)
  profileWrites = pending.catch(() => undefined)
  return pending
}
let lifecycle: LifecycleRegistry | null = null
/** True after a successful Connect that loaded library preview (kept through offline). */
let sessionActive = false
let connectionMode: ConnectionMode = 'disconnected'
let libraryGames: SearchResultItem[] = []
let libraryPreviewGames: SearchResultItem[] = []
let catalogRevision = 0
let verifiedAccountId = ''
let localInstalls: Record<
  string,
  { extractPath?: string; archivePath?: string; exePath?: string | null; sideloaded?: boolean }
> = {}
let heartbeatScheduler: HeartbeatScheduler | null = null
let gamesWithEnabledMods = new Set<string>()
let modsTrackingEnabled = true
let portGameUuids = new Set<string>()
let portInstalls: Record<string, PortInstall> = {}
const gameActivity = new Map<string, string>()
const busyGames = new Set<string>()
/** INSP-1: games whose save sync is waiting on the member's choice. */
const saveConflicts = new Map<string, SaveRevision>()
const archiveInstallOperations = new Map<string, string>()
async function ensureLifecycleRegistry(): Promise<LifecycleRegistry> {
  if (!lifecycle) {
    lifecycle = await hydrateLifecycleRegistry(undefined, () => {
      setStatus(
        'Install status could not be saved on this device. Check storage space and permissions.',
        'error',
      )
    })
  }
  return lifecycle
}
function setConnectionMode(mode: ConnectionMode): void {
  connectionMode = mode
}
let els: {
  baseUrl: HTMLInputElement
  token: HTMLInputElement
  connectBtn: HTMLButtonElement
  status: HTMLParagraphElement
  authSummary: HTMLParagraphElement
  library: HTMLElement
  lifecyclePanel: HTMLElement
}
function setStatus(message: string, tone: 'info' | 'error' | 'success' = 'info'): void {
  if (els.status.textContent !== message) {
    els.status.textContent = message
  }
  els.status.dataset.tone = tone
}
function setGameActivity(gameUuid: string, message: string): void {
  if (message) {
    gameActivity.set(gameUuid, message)
  } else {
    gameActivity.delete(gameUuid)
  }
  const card = els.library.querySelector(`[data-game-uuid="${CSS.escape(gameUuid)}"]`)
  if (!(card instanceof HTMLElement)) {
    return
  }
  let activityEl = card.querySelector('.activity')
  if (!message) {
    activityEl?.remove()
    return
  }
  if (!(activityEl instanceof HTMLElement)) {
    activityEl = document.createElement('p')
    activityEl.className = 'activity'
    card.appendChild(activityEl)
  }
  activityEl.textContent = message
}
function renderAuthSummary(): void {
  const snapshot = auth.snapshot()
  const mode = connectionModeLabel(connectionMode)
  els.authSummary.textContent = snapshot.hasToken
    ? `Server: ${snapshot.baseUrl || '(not set)'} · token configured · ${mode}`
    : `Not connected — enter server URL and API token. · ${mode}`
}
async function renderLifecyclePanel(): Promise<void> {
  const registry = lifecycle
  if (!registry) {
    return
  }
  const records = registry
    .snapshot()
    .filter(
      (record) =>
        sessionActive &&
        libraryGames.some((game) => game.uuid === record.gameUuid) &&
        (connectionMode === 'online' ||
          (localInstalls[record.gameUuid] && canLaunchGame(record.state))),
    )
  if (records.length === 0) {
    els.lifecyclePanel.innerHTML =
      '<p class="muted">Lifecycle states appear after you load games (all start as <code>not_downloaded</code>).</p>'
    return
  }
  const installs = localInstalls
  const nameByUuid = new Map(
    libraryGames.map((g) => [g.uuid, typeof g.name === 'string' ? g.name : g.uuid]),
  )
  const rows = records
    .map((record) => {
      const install = installs[record.gameUuid]
      const title = nameByUuid.get(record.gameUuid) || record.gameUuid
      const stateClass = record.state === 'update_available' ? 'state-update' : 'state-ok'
      const pathBit = install?.extractPath
        ? `<div class="install-path"><code>${escapeHtml(install.extractPath)}</code></div>`
        : '<div class="install-path muted">No local install path</div>'
      const exeBit = install?.exePath
        ? `<div class="install-exe muted">exe: <code>${escapeHtml(install.exePath)}</code></div>`
        : ''
      const revealBit = install?.extractPath
        ? `<button type="button" class="action-btn secondary action-btn--reveal" data-action="reveal_path" data-uuid="${escapeHtml(record.gameUuid)}" title="Open install folder in Explorer / Finder">Show in Explorer</button>`
        : ''
      return `<li class="${stateClass}">
        <div><strong>${escapeHtml(title)}</strong> — <span class="state-pill">${escapeHtml(record.state)}</span></div>
        <div class="uuid muted"><code>${escapeHtml(record.gameUuid)}</code></div>
        ${pathBit}${exeBit}${revealBit}
      </li>`
    })
    .join('')
  els.lifecyclePanel.innerHTML = `<ul class="lifecycle-list">${rows}</ul>`
}
function lifecycleActionsFor(state: GameLifecycleState): LifecycleAction[] {
  const actions: LifecycleAction[] = ['download', 'install', 'update', 'uninstall']
  return actions.filter((action) => canPerformAction(state, action))
}
function renderLibrary(): void {
  const registry = lifecycle
  portInstalls = typeof localStorage === 'undefined' ? {} : loadPortInstalls()
  if (!sessionActive) {
    els.library.innerHTML = '<p class="muted">Connect to load your library preview.</p>'
    renderLifecyclePanel()
    return
  }
  if (!registry) {
    els.library.innerHTML = '<p class="muted">Loading lifecycle registry…</p>'
    return
  }
  const visibleGames =
    connectionMode !== 'online'
      ? installedOfflineGames(libraryGames as OfflineShelfGame[], localInstalls, (uuid) =>
          canLaunchGame(registry.get(uuid)),
        )
      : libraryGames
  if (visibleGames.length === 0) {
    els.library.innerHTML =
      connectionMode !== 'online'
        ? '<p class="muted">No locally installed games from this verified account are available offline. Connect while online to refresh the Installed shelf.</p>'
        : '<p class="muted">Connected, but no games returned from search. Try another server or query later.</p>'
    renderLifecyclePanel()
    return
  }
  const offlineBanner =
    connectionMode !== 'online'
      ? `<p class="offline-banner" role="status">Local Installed shelf — these titles were previously verified for this server account on this device. Play and Reveal use local files; anyone with OS-level access to those files may also access them. Reconnect to refresh server access.</p>`
      : ''
  const cards = visibleGames
    .map((game) => {
      const uuid = game.uuid
      const name = typeof game.name === 'string' ? game.name : uuid
      const state = registry.get(uuid)
      const sideloaded = Boolean(localInstalls[uuid]?.sideloaded)
      const actions = (connectionMode !== 'online' ? [] : lifecycleActionsFor(state)).filter(
        // A sideloaded game updates the way it was installed, outside Oneirodex.
        (action) => !(sideloaded && action === 'update'),
      )
      const isBusy = busyGames.has(uuid)
      const activity = gameActivity.get(uuid)
      const actionButtons = actions
        .map((action) => {
          const blocked = isActionBlockedOffline(action, connectionMode)
          const title = blocked ? ` title="${escapeHtml(offlineBlockReason(action))}"` : ''
          const disabled = isBusy || blocked ? 'disabled' : ''
          const updateClass =
            action === 'update' && state === 'update_available' ? ' action-btn--update' : ''
          const label =
            sideloaded && action === 'uninstall'
              ? 'Remove folder'
              : action.replace(/_/g, ' ').replace(/^./, (letter) => letter.toUpperCase())
          return `<button type="button" class="action-btn secondary${updateClass}" data-action="${action}" data-uuid="${escapeHtml(uuid)}"${title} ${disabled}>${label}</button>`
        })
        .join('')
      const cancelInstallButton = archiveInstallOperations.has(uuid)
        ? `<button type="button" class="action-btn secondary action-btn--cancel-install" data-action="cancel_install" data-uuid="${escapeHtml(uuid)}">Cancel install</button>`
        : ''
      const playButton = canLaunchGame(state)
        ? `<button type="button" class="action-btn primary play-btn" data-action="play" data-uuid="${escapeHtml(uuid)}" ${isBusy ? 'disabled' : ''}>Play</button>`
        : ''
      const modBlocked = modApplyBlockedReason({
        connectionOnline: connectionMode === 'online',
        modsTrackingEnabled,
        installed: canLaunchGame(state),
      })
      const modTitle = modBlocked
        ? ` title="${escapeHtml(modBlocked)}"`
        : ` title="${escapeHtml(modApplyUiHint(connectionMode === 'online'))}"`
      const modDisabled = isBusy || Boolean(modBlocked) ? 'disabled' : ''
      const modButton =
        connectionMode === 'online' &&
        modsTrackingEnabled &&
        (gamesWithEnabledMods.has(uuid) || canLaunchGame(state))
          ? `<button type="button" class="action-btn secondary action-btn--mods" data-action="apply_mods" data-uuid="${escapeHtml(uuid)}"${modTitle} ${modDisabled}>Apply mods</button>`
          : ''
      const revealButton = canLaunchGame(state)
        ? `<button type="button" class="action-btn secondary action-btn--reveal" data-action="reveal_path" data-uuid="${escapeHtml(uuid)}" title="Open install folder in Explorer / Finder">Show in Explorer</button>`
        : ''
      const sideloadButton =
        connectionMode === 'online' && !canLaunchGame(state) && !archiveInstallOperations.has(uuid)
          ? `<button type="button" class="action-btn secondary action-btn--sideload" data-action="sideload" data-uuid="${escapeHtml(uuid)}" title="Already installed this game yourself? Pick its folder." ${isBusy ? 'disabled' : ''}>Add installed folder…</button>`
          : ''
      const portHtml = portControls(uuid, isBusy)
      const redistCount = canLaunchGame(state) ? pendingRedists(uuid).length : 0
      const redistButton =
        redistCount > 0 && currentPortOs() === 'windows'
          ? `<button type="button" class="action-btn secondary" data-action="redist_install" data-uuid="${escapeHtml(uuid)}" title="This game ships runtimes it needs (Visual C++, DirectX and similar). Each asks Windows for permission." ${isBusy ? 'disabled' : ''}>Install runtimes (${redistCount})</button>`
          : ''
      const checkButton = canLaunchGame(state)
        ? `<button type="button" class="action-btn secondary" data-action="check_up" data-uuid="${escapeHtml(uuid)}" title="Looks for the reason a game does not start. Nothing is changed." ${isBusy ? 'disabled' : ''}>Will not start?</button>`
        : ''
      const saveConflict = saveConflicts.get(uuid)
      const saveSyncButton =
        connectionMode === 'online' && canLaunchGame(state)
          ? saveConflict
            ? `<button type="button" class="action-btn secondary" data-action="save_keep_local" data-uuid="${escapeHtml(uuid)}" ${isBusy ? 'disabled' : ''}>Keep this computer's saves</button><button type="button" class="action-btn secondary" data-action="save_use_server" data-uuid="${escapeHtml(uuid)}" ${isBusy ? 'disabled' : ''}>Use ${escapeHtml(saveConflict.device_name)}'s saves</button>`
            : `<button type="button" class="action-btn secondary" data-action="save_sync" data-uuid="${escapeHtml(uuid)}" title="Upload this computer's saves, or restore newer ones from another device." ${isBusy ? 'disabled' : ''}>Sync saves</button>`
          : ''
      const activityHtml = activity ? `<p class="activity">${escapeHtml(activity)}</p>` : ''
      return `
        <article class="game-card" data-game-uuid="${escapeHtml(uuid)}">
          <h3>${escapeHtml(name)}</h3>
          <p class="uuid">${escapeHtml(uuid)}</p>
          <p class="state">State: <strong>${escapeHtml(state)}</strong></p>
          ${activityHtml}${portHtml}
          <div class="actions">${playButton}${revealButton}${modButton}${cancelInstallButton}${redistButton}${checkButton}${saveSyncButton}${actionButtons}${sideloadButton}${!actionButtons && !playButton && !modButton && !revealButton && !cancelInstallButton && !sideloadButton ? '<span class="muted">No actions</span>' : ''}</div>
        </article>
      `
    })
    .join('')
  els.library.innerHTML = `${offlineBanner}<div class="game-grid">${cards}</div>`
  renderLifecyclePanel()
}
/** Native port row (RECOMP-01): Get, or Play / Remove once it is installed here. */
function portControls(uuid: string, isBusy: boolean): string {
  const id = escapeHtml(uuid)
  const disabled = isBusy ? 'disabled' : ''
  const port = portInstalls[uuid]
  if (port) {
    const hint = romHandoffHint(localInstalls[uuid]?.extractPath)
    return `<div class="port-row">
      <p class="muted port-hint">${escapeHtml(hint)}</p>
      <div class="actions">
        <button type="button" class="action-btn primary" data-action="port_play" data-uuid="${id}" ${disabled}>Play ${escapeHtml(port.name)}</button>
        <button type="button" class="action-btn secondary" data-action="port_remove" data-uuid="${id}" title="Delete the port's folder. The game and its ROM stay." ${disabled}>Remove port</button>
      </div>
    </div>`
  }
  if (connectionMode !== 'online' || !portGameUuids.has(uuid)) return ''
  return `<div class="port-row actions">
    <button type="button" class="action-btn secondary" data-action="port_install" data-uuid="${id}" title="Install the native port your server keeps for this game." ${disabled}>Get native port</button>
  </div>`
}

async function runPortAction(action: string, uuid: string): Promise<void> {
  if (busyGames.has(uuid)) return
  if (action === 'port_play') {
    const port = portInstalls[uuid]
    if (port) await runPlayAction(uuid, port)
    return
  }
  busyGames.add(uuid)
  try {
    if (action === 'port_remove') {
      await removePort(uuid)
      setGameActivity(uuid, 'Removed the native port.')
      setStatus('Native port removed. The game and its ROM were not touched.', 'success')
      return
    }
    const operationAuth = auth
    const api = createDesktopApi(operationAuth)
    setGameActivity(uuid, 'Looking for a native port…')
    renderLibrary()
    const os = currentPortOs()
    const choice = installablePort(await fetchPortOffers(api, uuid), os)
    if (!choice) {
      setGameActivity(uuid, 'Your server has no build of this port for this system.')
      setStatus('Ask your librarian to add a build for this system to the Ports folder.', 'info')
      return
    }
    setGameActivity(uuid, `Downloading ${choice.offer.name}…`)
    renderLibrary()
    const install = await installPort(api, operationAuth, uuid, choice.offer, choice.pkg.os)
    setGameActivity(uuid, `${install.name} is installed.`)
    setStatus(
      `${install.name} is installed. ${romHandoffHint(localInstalls[uuid]?.extractPath)}`,
      'success',
    )
  } finally {
    busyGames.delete(uuid)
    renderLibrary()
  }
}

async function hydrateFromDisk(): Promise<void> {
  const stored = await loadStoredConfig()
  try {
    auth.setBaseUrl(stored.baseUrl)
  } catch (error) {
    // A URL saved by an older build that the transport policy now refuses (plain
    // http:// to a public host). It stays visible in the form so it can be
    // corrected, but never reaches the auth store — so no request carries the token.
    setStatus(error instanceof Error ? error.message : String(error), 'error')
  }
  auth.setToken(stored.token)
  try {
    await auth.hydrateFromKeychain(keychainAdapter)
  } catch (error) {
    logCompanion(
      'keyring',
      `hydrate failed: ${error instanceof Error ? error.message : String(error)}`,
    )
    setStatus(formatKeychainError(error), 'error')
  }
  els.baseUrl.value = auth.getBaseUrl() || stored.baseUrl
  const token = auth.getToken()
  els.token.value = token ? normalizeOneirodexToken(token) : ''
  renderAuthSummary()
}

interface VerifiedLocalShelf {
  accountId: string
  games: SearchResultItem[]
  installs: typeof localInstalls
}

async function loadVerifiedOfflineShelf(
  serverUrl: string,
  token: string,
): Promise<VerifiedLocalShelf | null> {
  try {
    const shelf = await loadOfflineInstalledShelf({
      serverUrl,
      deviceId: getOrCreateDeviceId(),
      token,
    })
    if (!shelf) return null
    const installs = await loadInstallsFromDisk()
    return {
      accountId: shelf.accountId,
      games: installedOfflineGames(shelf.games, installs, (uuid) =>
        Boolean(lifecycle && canLaunchGame(lifecycle.get(uuid))),
      ) as SearchResultItem[],
      installs,
    }
  } catch {
    return null
  }
}

class AccountIdentityChangedError extends Error {
  constructor() {
    super(
      'Server account identity changed. Reconnect with the intended account; previous catalog metadata has been cleared.',
    )
  }
}

function displayConnectionFailure(error: unknown, message = formatDesktopApiError(error)): void {
  const cause = classifyConnectionError(error)
  setConnectionMode(
    isConnectionUnavailable(error)
      ? 'offline'
      : cause === 'unauthorized' || cause === 'forbidden'
        ? 'denied'
        : 'error',
  )
  libraryGames = installedOfflineGames(libraryGames as OfflineShelfGame[], localInstalls, (uuid) =>
    Boolean(lifecycle && canLaunchGame(lifecycle.get(uuid))),
  ) as SearchResultItem[]
  if (error instanceof AccountIdentityChangedError) {
    stopAllLaunchWatchers()
    heartbeatScheduler?.stop()
    heartbeatScheduler = null
    libraryGames = []
    libraryPreviewGames = []
    verifiedAccountId = ''
    try {
      clearOfflineInstalledShelf()
    } catch {
      /* UI stays cleared even if local storage refuses. */
    }
  }
  sessionActive = libraryGames.length > 0
  const reason = connectionMode === 'denied' ? `Server access denied. ${message}` : message
  setStatus(
    `${reason}${sessionActive ? ' Showing local installs from this previously verified account; server actions remain unavailable.' : ''}`,
    'error',
  )
  renderAuthSummary()
  renderLibrary()
}

/** Identity and ACL must refresh before online actions or recovered commands resume. */
async function refreshAccount(
  connectionAuth: typeof auth,
  current: () => boolean,
  expectedAccountId: string,
): Promise<string | null> {
  const revision = ++catalogRevision
  const latest = () => current() && revision === catalogRevision
  const api = createDesktopApi(connectionAuth)
  const identity = await api.device.identity()
  if (!identity || typeof identity.account_id !== 'string' || !identity.account_id)
    throw new DesktopTransportError('protocol')
  if (expectedAccountId && identity.account_id !== expectedAccountId)
    throw new AccountIdentityChangedError()
  const games = await fetchLibraryPreview(api, 12, true)
  const installs = await loadInstallsFromDisk()
  const installed = await readInstalledShelf(
    api,
    installs,
    (uuid) => Boolean(lifecycle && canLaunchGame(lifecycle.get(uuid))),
    games,
    latest,
  )
  const mods = await fetchModsSummaryGameUuids(connectionAuth).catch(() => ({
    gameUuids: new Set<string>(),
    trackingEnabled: false,
  }))
  const ports = await fetchPortGameUuids(
    api,
    [...games, ...installed].map((game) => game.uuid),
  ).catch(() => new Set<string>())
  if (!latest()) return null
  let warning: string | null = null
  try {
    await saveOfflineInstalledShelf(
      {
        serverUrl: connectionAuth.getBaseUrl(),
        accountId: identity.account_id,
        deviceId: getOrCreateDeviceId(),
        token: connectionAuth.getToken()!,
      },
      installed,
      localStorage,
      latest,
    )
  } catch {
    warning = 'Connected, but the offline Installed shelf could not be saved on this device.'
  }
  if (!latest()) return null
  verifiedAccountId = identity.account_id
  libraryPreviewGames = games
  libraryGames = [...new Map([...games, ...installed].map((game) => [game.uuid, game])).values()]
  localInstalls = installs
  gamesWithEnabledMods = mods.gameUuids
  portGameUuids = ports
  modsTrackingEnabled = mods.trackingEnabled
  sessionActive = true
  const profileCurrent = () => current() && verifiedAccountId === identity.account_id
  // Identity and library ACL refreshed above; cached shelf hydration never
  // enters this recovery path. Do not delay a usable connection on reporting.
  void launchProfileBinding({
    serverUrl: connectionAuth.getBaseUrl(),
    accountId: identity.account_id,
    deviceId: getOrCreateDeviceId(),
    token: connectionAuth.getToken()!,
  })
    .then(async (binding) => {
      if (!binding || !profileCurrent()) return
      const recovered = await launchRecovery.resume(api, binding, profileCurrent)
      if (!profileCurrent()) return
      if (recovered.unverified)
        setStatus(
          'Connected. Some running game records could not be verified; their playtime was not resumed.',
          'info',
        )
      else if (recovered.resumed)
        setStatus(`Playtime resumed for ${recovered.resumed} verified running game(s).`, 'info')
    })
    .catch(() => {
      if (profileCurrent())
        setStatus(
          'Connected. Running game recovery is unavailable; local games remain usable.',
          'info',
        )
    })
  return warning
}

async function handleConnect(): Promise<void> {
  if (busyGames.size > 0) {
    setStatus(
      'Finish or cancel the active local operation before switching the connection.',
      'info',
    )
    return
  }
  els.connectBtn.disabled = false
  const epoch = ++connectionEpoch
  const current = () => epoch === connectionEpoch
  stopAllLaunchWatchers()
  heartbeatScheduler?.stop()
  heartbeatScheduler = null
  sessionActive = false
  libraryGames = []
  libraryPreviewGames = []
  localInstalls = {}
  verifiedAccountId = ''
  lastPlayedGameUuid = null
  auth = createAuthStore()
  setConnectionMode('disconnected')
  renderAuthSummary()
  renderLibrary()
  const baseUrl = normalizeBaseUrl(els.baseUrl.value)
  const token = normalizeOneirodexToken(els.token.value)
  logCompanion('connect', describeTokenPaste(els.token.value))
  els.baseUrl.value = baseUrl
  els.token.value = token
  if (!baseUrl) {
    setStatus('Enter a server base URL.', 'error')
    return
  }
  const serverCheck = checkServerUrl(baseUrl)
  if (!serverCheck.ok) {
    setStatus(serverCheck.message, 'error')
    return
  }
  if (!token || !isOneirodexToken(token)) {
    setStatus(shapeInvalidConnectionResult().message, 'error')
    return
  }
  const connectionAuth = createAuthStore({ baseUrl, token })
  auth = connectionAuth
  els.connectBtn.disabled = true
  setConnectionMode('connecting')
  renderAuthSummary()
  setStatus('Connecting…', 'info')
  try {
    const cached = await loadVerifiedOfflineShelf(baseUrl, token)
    if (!current()) return
    const api = createDesktopApi(connectionAuth)
    const result = await validateConnection(api)
    if (!current()) return
    if (!result.ok) {
      if (cached) {
        libraryGames = cached.games
        localInstalls = cached.installs
        verifiedAccountId = cached.accountId
      }
      const mode: ConnectionMode =
        result.cause === 'network'
          ? 'offline'
          : result.cause === 'unauthorized' || result.cause === 'forbidden'
            ? 'denied'
            : 'error'
      setConnectionMode(mode)
      sessionActive = libraryGames.length > 0
      setStatus(
        `${mode === 'denied' ? 'Server access denied. ' : ''}${result.message}${sessionActive ? ' Showing local installs from this previously verified account; server actions remain unavailable.' : ''}`,
        'error',
      )
      renderAuthSummary()
      renderLibrary()
      return
    }
    // Retain matching historical local files if a subsequent identity/search/persistence request fails.
    if (cached) {
      libraryGames = cached.games
      localInstalls = cached.installs
      verifiedAccountId = cached.accountId
    }
    const warning = await refreshAccount(connectionAuth, current, cached?.accountId ?? '')
    if (!current()) return
    await queueProfileWrite(async () => {
      if (!current()) return
      await saveStoredConfig({ baseUrl, token })
      if (current()) await connectionAuth.persistToKeychain(keychainAdapter)
    })
    if (!current()) return
    setConnectionMode('online')
    const registry = await ensureLifecycleRegistry()
    if (!current()) return
    mergeUpdateSignalsFromLibrary(registry, libraryGames)
    setStatus(
      warning ??
        `Connected (${result.collectionCount} collection${result.collectionCount === 1 ? '' : 's'}).`,
      warning ? 'info' : 'success',
    )
    renderAuthSummary()
    renderLibrary()
    heartbeatScheduler = startClientHeartbeat(connectionAuth, {
      deviceKind: 'companion',
      unreachableAfterFailures: 2,
      onReachable: async () => {
        if (!current() || connectionMode === 'online') return
        const warning = await refreshAccount(connectionAuth, current, verifiedAccountId)
        if (!current()) return
        setConnectionMode('online')
        setStatus(
          warning ?? 'Server access refreshed — Download / Update re-enabled.',
          warning ? 'info' : 'success',
        )
        renderAuthSummary()
        renderLibrary()
      },
      onUnreachable: (error) => {
        if (current()) displayConnectionFailure(error)
      },
      onFailure: (error) => {
        if (current()) displayConnectionFailure(error)
      },
      onCommands: async (command) => {
        if (command.action === 'open_path') {
          // No `allowedRoots` here, deliberately: the path is a *server* path for a
          // library folder, and the companion cannot know which local mapping of it
          // (a drive letter, a mount) this PC uses — the server never tells it the
          // library roots. The guard for a hostile server is therefore the
          // validation in `revealPathInOs` and `validate_reveal_path` (Rust), which
          // refuse UNC and device paths before touching the filesystem.
          return runOpenPathCommand(command.path || '', { select: command.select })
        }
        if (isActionBlockedOffline(command.action, connectionMode)) {
          setStatus(offlineBlockReason(command.action), 'error')
          return 'busy'
        }
        if (command.action === 'apply_patch') {
          return runApplyPatchCommand(command.game_uuid, command.version_uuid)
        }
        if (command.action === 'apply_mod_pack') {
          return runApplyModPackCommand(command.game_uuid)
        }
        return runGameAction(command.action, command.game_uuid, {
          kind: command.kind,
          versionUuid: command.version_uuid,
        })
      },
    })
    // Server lifecycle is optional; catalog authority comes from identity and ACL-filtered search.
    await pullLifecycleRegistryFromServer(connectionAuth, registry)
    if (!current()) return
    await syncLifecycleRegistryToServer(
      connectionAuth,
      registry.snapshot().filter((row) => libraryGames.some((game) => game.uuid === row.gameUuid)),
    )
  } catch (error) {
    if (current()) displayConnectionFailure(error)
  } finally {
    if (current()) els.connectBtn.disabled = false
  }
}
/** Clear local profile metadata/credentials; installed files and running games remain OS-owned. */
async function forgetAccount(): Promise<void> {
  if (busyGames.size > 0) {
    setStatus('Finish or cancel the active local operation before forgetting the account.', 'info')
    return
  }
  const forgottenUrl = auth.getBaseUrl()
  const epoch = ++connectionEpoch
  stopAllLaunchWatchers()
  heartbeatScheduler?.stop()
  heartbeatScheduler = null
  auth = createAuthStore()
  sessionActive = false
  verifiedAccountId = ''
  libraryGames = []
  libraryPreviewGames = []
  localInstalls = {}
  gamesWithEnabledMods = new Set()
  gameActivity.clear()
  lastPlayedGameUuid = null
  els.baseUrl.value = ''
  els.token.value = ''
  els.connectBtn.disabled = true
  setConnectionMode('disconnected')
  renderAuthSummary()
  renderLibrary()
  const problems: string[] = []
  try {
    await launchRecovery.forget()
  } catch {
    problems.push('launch recovery bindings')
  }
  try {
    clearOfflineInstalledShelf()
  } catch {
    problems.push('cached titles')
  }
  await queueProfileWrite(async () => {
    try {
      await saveStoredConfig({ baseUrl: '', token: null })
    } catch {
      problems.push('saved server URL')
    }
    try {
      await keychainAdapter.clear()
      const saved = listServers().find((row) => row.baseUrl === forgottenUrl)
      if (saved) await removeServer(saved.id)
    } catch {
      problems.push('OS credential store')
    }
  })
  if (epoch !== connectionEpoch) return
  setStatus(
    problems.length
      ? `Could not fully forget this account: ${problems.join(', ')}. Retry after checking local access. The visible profile was cleared; game files and saves remain.`
      : 'Account and cached titles forgotten on this device. Game files and saves remain; running games are unchanged. Site sign-ins in other windows and the server token are separate.',
    problems.length ? 'error' : 'info',
  )
  els.connectBtn.disabled = false
}

/** The game most recently launched from this seat — the overlay's subject (INSP-45). */
let lastPlayedGameUuid: string | null = null

/** An oneirodex://launch link: only an installed game, and only after the user confirms. */
async function handleLaunchLink(uuid: string): Promise<void> {
  const registry = await ensureLifecycleRegistry()
  const game = libraryGames.find((item) => item.uuid === uuid)
  if (!game || !localInstalls[uuid] || !canLaunchGame(registry.get(uuid))) {
    setStatus('That launch link is for a game that is not installed on this PC.', 'error')
    return
  }
  const name = typeof game.name === 'string' && game.name ? game.name : 'this game'
  if (!(await confirmLinkLaunch(name))) {
    setStatus('Launch canceled.', 'info')
    return
  }
  try {
    await runPlayAction(uuid)
  } catch (error) {
    const message = formatDesktopApiError(error)
    setGameActivity(uuid, `Error: ${message}`)
    renderLibrary()
    setStatus(message, 'error')
  }
}

async function runPlayAction(uuid: string, port?: PortInstall): Promise<void> {
  if (!lifecycle || busyGames.has(uuid)) {
    return
  }
  busyGames.add(uuid)
  const operationAuth = auth
  const epoch = connectionEpoch
  const accountId = verifiedAccountId
  const profileCurrent = () =>
    epoch === connectionEpoch && auth === operationAuth && verifiedAccountId === accountId
  const api = createDesktopApi(operationAuth)
  try {
    setGameActivity(uuid, 'Launching…')
    renderLibrary()
    // INSP-25: load (or unload) this game's gamepad-to-keyboard layout first.
    const padNote = await fetchPadMapping(
      connectionMode === 'online' ? operationAuth.getBaseUrl() : null,
      operationAuth.getToken(),
      uuid,
    )
      .then((mapping) => (port ? null : applyPadLayout(uuid, mapping)))
      .catch(() => null)
    const binding = await launchProfileBinding({
      serverUrl: operationAuth.getBaseUrl(),
      accountId,
      deviceId: getOrCreateDeviceId(),
      token: operationAuth.getToken() ?? '',
    }).catch(() => null)
    const { pid, sessionId, trackingOwnedElsewhere } = await kickoffLaunch(
      api,
      uuid,
      {
        profileBinding: binding,
        current: profileCurrent,
        canReport: () => connectionMode === 'online',
      },
      port ? portLaunchRecord(port) : undefined,
    )
    if (!profileCurrent()) return
    lastPlayedGameUuid = uuid
    setGameActivity(uuid, `Playing (pid ${pid})`)
    renderLibrary()
    setStatus(
      trackingOwnedElsewhere
        ? `Launched ${uuid}. Another companion owns playtime reporting for this game.`
        : sessionId === null
          ? `Launched ${uuid}. Playtime tracking is unavailable.`
          : `Launched ${uuid}.${padNote ? ` ${padNote}` : ''}`,
      'success',
    )
  } finally {
    busyGames.delete(uuid)
    renderLibrary()
  }
}

/** INSP-14: look for runtime installers a freshly installed Windows game ships. */
async function offerRedists(uuid: string): Promise<void> {
  if (currentPortOs() !== 'windows') return
  try {
    const installPath = (await loadInstallsFromDisk())[uuid]?.extractPath
    if (!installPath) return
    const pending = await scanRedists(uuid, installPath)
    if (pending.length) {
      setGameActivity(
        uuid,
        `This game ships ${pending.length} runtime installer${pending.length === 1 ? '' : 's'}. Use Install runtimes if it does not start.`,
      )
    }
  } catch {
    forgetRedists(uuid)
  }
}

/** Whether the game brought runtime installers this computer can run. */
function hasRuntimes(uuid: string): boolean {
  return currentPortOs() === 'windows' && pendingRedists(uuid).length > 0
}

/** Look for the reason a game does not start, and say it in plain words. */
async function runCheckUp(uuid: string): Promise<void> {
  const install = (await loadInstallsFromDisk())[uuid]
  if (!install) throw new Error('This game has no folder on this computer.')
  setStatus('Looking at the game’s files…')
  const canInstall = hasRuntimes(uuid)
  const lines = describeFindings(await checkGame(uuid, install), canInstall)
  setStatus('')
  const name = libraryGames.find((game) => game.uuid === uuid)?.name
  showCheckResult(
    typeof name === 'string' && name ? name : 'this game',
    lines,
    canInstall ? () => void runRedistInstall(uuid) : undefined,
  )
}

async function runRedistInstall(uuid: string): Promise<void> {
  if (busyGames.has(uuid)) return
  busyGames.add(uuid)
  try {
    const installPath = (await loadInstallsFromDisk())[uuid]?.extractPath
    if (!installPath) throw new Error('No local install folder for this game.')
    const report = await runPendingRedists(uuid, installPath, (label, index, total) => {
      setGameActivity(
        uuid,
        `Installing ${label} (${index} of ${total})… Approve the Windows prompt.`,
      )
      renderLibrary()
    })
    const message = describeRedistReport(report)
    setGameActivity(uuid, message)
    setStatus(message, report.failed.length ? 'error' : 'success')
  } catch (error) {
    const message = formatDesktopApiError(error)
    setGameActivity(uuid, `Error: ${message}`)
    setStatus(message, 'error')
  } finally {
    busyGames.delete(uuid)
    renderLibrary()
  }
}

/** Cross-device PC save sync for one installed game (INSP-1). */
async function runSaveSync(uuid: string, resolve?: 'keep_local' | 'use_server'): Promise<void> {
  if (busyGames.has(uuid)) return
  const baseUrl = auth.getBaseUrl()
  const token = auth.getToken()
  if (!baseUrl || !token) {
    setStatus('Connect to your server before syncing saves.', 'error')
    return
  }
  busyGames.add(uuid)
  setGameActivity(uuid, 'Syncing saves…')
  renderLibrary()
  try {
    const details = await createDesktopApi(auth).game.details(uuid)
    const templates = saveTemplates(details.save_paths)
    if (templates.length === 0) {
      setGameActivity(uuid, 'No known save folders for this game.')
      setStatus('The save manifest does not list folders for this game yet.', 'info')
      return
    }
    const installPath = (await loadInstallsFromDisk())[uuid]?.extractPath ?? null
    const folders = await expandSaveFolders(
      templates,
      await tauriResolvers(async () => installPath),
    )
    if (folders.length === 0) {
      setGameActivity(uuid, 'Its save folders do not apply to this computer.')
      return
    }
    const { appDataDir, join } = await import('@tauri-apps/api/path')
    const outcome = await syncGameSaves({
      server: { baseUrl, token },
      gameUuid: uuid,
      folders,
      backupDir: await join(await appDataDir(), 'save-backups', uuid),
      deviceName: `Companion on ${navigator.platform || 'this computer'}`,
      resolve,
    })
    if (outcome.kind === 'conflict') saveConflicts.set(uuid, outcome.head)
    else saveConflicts.delete(uuid)
    const message = describeSyncOutcome(outcome)
    setGameActivity(uuid, message)
    setStatus(message, outcome.kind === 'conflict' ? 'info' : 'success')
  } catch (error) {
    const message = formatDesktopApiError(error)
    setGameActivity(uuid, `Error: ${message}`)
    setStatus(message, 'error')
  } finally {
    busyGames.delete(uuid)
    renderLibrary()
  }
}

/** Reveal a path from a queued web command (library / unmatched) or local install. */
async function runOpenPathCommand(
  rawPath: string,
  options: { select?: boolean; allowedRoots?: string[] } = {},
): Promise<'ok' | 'busy' | 'error'> {
  let target = rawPath
  if (hasSavePlaceholder(rawPath)) {
    // INSP-1: a save-location template from the community manifest — expand
    // it for this PC, or say which placeholder this machine cannot fill.
    const expanded = await expandSavePath(rawPath, await tauriResolvers())
    if (!expanded.ok) {
      setStatus(
        `Cannot open that save folder here: ${expanded.missing} is not known on this PC.`,
        'error',
      )
      return 'error'
    }
    target = expanded.path
  }
  const result = await revealPathInOs(target, {
    select: options.select,
    allowedRoots: options.allowedRoots,
  })
  if (!result.ok) {
    setStatus(result.error, 'error')
    return 'error'
  }
  setStatus(`Opened in file manager: ${result.path}`, 'success')
  return 'ok'
}

async function runRevealInstallAction(uuid: string): Promise<void> {
  try {
    const installs = await loadInstallsFromDisk()
    const extractPath = installs[uuid]?.extractPath
    if (!extractPath) {
      setStatus('No local install path to open.', 'error')
      return
    }
    let allowedRoots: string[] | undefined
    try {
      allowedRoots = [await getInstallsDir()]
    } catch {
      allowedRoots = undefined
    }
    await runOpenPathCommand(extractPath, { select: false, allowedRoots })
  } catch (error) {
    setStatus(formatDesktopApiError(error), 'error')
  }
}
async function runApplyPatchCommand(
  uuid: string,
  versionUuid?: string,
): Promise<'ok' | 'busy' | 'error'> {
  if (busyGames.has(uuid)) {
    return 'busy'
  }
  if (isActionBlockedOffline('apply_patch', connectionMode)) {
    setStatus(offlineBlockReason('apply_patch'), 'error')
    return 'busy'
  }
  if (!versionUuid) {
    setStatus('apply_patch requires a patch version', 'error')
    return 'error'
  }
  busyGames.add(uuid)
  let outcome: 'ok' | 'busy' | 'error' = 'ok'
  try {
    const romPath = (await loadInstallsFromDisk())[uuid]?.archivePath
    if (!romPath) {
      throw new Error('Install the base game in this companion before applying a patch.')
    }
    setGameActivity(uuid, 'Staging translation patch…')
    const authHeader = auth.authorizationHeader()
    const staged = await stagePatchFile({
      gameUuid: uuid,
      patchUuid: versionUuid,
      apiBase: auth.getBaseUrl() || undefined,
      authHeader: authHeader || undefined,
    })
    if (!staged.ok) {
      throw new Error(staged.error)
    }
    setGameActivity(uuid, 'Applying patch with Flips…')
    let applied = await kickoffApplyPatch({
      gameUuid: uuid,
      patchPath: staged.path,
      romPath,
    }).finally(async () => {
      const { invoke } = await import('@tauri-apps/api/core')
      await invoke('remove_path', { path: staged.path }).catch(() => undefined)
    })
    if (!applied.ok) {
      // INSP-20: Flips reads IPS and BPS only and needs FLIPS_PATH; the server
      // applies every supported format (xdelta, PPF, UPS too).
      const flipsError = applied.error
      setGameActivity(uuid, 'Asking the server to apply the patch…')
      applied = await fetchServerPatchedRom({
        gameUuid: uuid,
        patchUuid: versionUuid,
        apiBase: auth.getBaseUrl() || undefined,
        authHeader: authHeader || undefined,
      })
      if (!applied.ok) {
        throw new Error(`${applied.error} (Flips: ${flipsError})`)
      }
    }
    setStatus(`Patched ROM written to ${applied.outputPath}`, 'success')
  } catch (error) {
    outcome = 'error'
    const message = formatDesktopApiError(error)
    setGameActivity(uuid, `Error: ${message}`)
    setStatus(message, 'error')
  } finally {
    busyGames.delete(uuid)
    if (outcome === 'ok') {
      setGameActivity(uuid, '')
    }
    renderLibrary()
  }
  return outcome
}
async function runApplyModPackCommand(uuid: string): Promise<'ok' | 'busy' | 'error'> {
  if (busyGames.has(uuid)) {
    return 'busy'
  }
  if (isActionBlockedOffline('apply_mods', connectionMode)) {
    setStatus(offlineBlockReason('apply_mods'), 'error')
    return 'busy'
  }
  busyGames.add(uuid)
  let outcome: 'ok' | 'busy' | 'error' = 'ok'
  try {
    setGameActivity(uuid, 'Fetching enabled mods…')
    renderLibrary()
    const applied = await kickoffApplyModPack(auth, uuid)
    if (!applied.ok) {
      throw new Error(applied.error)
    }
    setStatus(
      `Applied ${applied.appliedMods} mod pack(s) (${applied.filesApplied} file(s)) for ${uuid}${
        applied.profileName ? ` — profile ${applied.profileName}` : ''
      }.${applied.loaderHint ? ` ${applied.loaderHint}` : ''} WebRetro cannot load PC mods.`,
      'success',
    )
  } catch (error) {
    outcome = 'error'
    const message = formatDesktopApiError(error)
    setGameActivity(uuid, `Error: ${message}`)
    setStatus(message, 'error')
  } finally {
    busyGames.delete(uuid)
    if (outcome === 'ok') {
      setGameActivity(uuid, '')
    }
    renderLibrary()
  }
  return outcome
}
async function runApplyModPackAction(uuid: string): Promise<void> {
  if (!lifecycle || busyGames.has(uuid)) {
    return
  }
  await runApplyModPackCommand(uuid)
}
/** Install-relative save folders the community manifest knows for a game. */
async function knownInFolderSaves(
  api: ReturnType<typeof createDesktopApi>,
  uuid: string,
): Promise<string[]> {
  try {
    const details = await api.game.details(uuid)
    return installRelativeSavePaths(details.save_paths)
  } catch {
    return []
  }
}
async function runGameAction(
  action: LifecycleAction,
  uuid: string,
  options: {
    kind?: 'base' | 'update' | 'extra'
    versionUuid?: string
    /** Uninstall only: the member's choice; a server command keeps saves. */
    uninstall?: UninstallChoice
    keepSaves?: string[]
  } = {},
): Promise<'ok' | 'busy' | 'error'> {
  const registry = lifecycle
  if (!registry) {
    return 'error'
  }
  if (busyGames.has(uuid)) {
    return 'busy'
  }
  if (isActionBlockedOffline(action, connectionMode)) {
    setStatus(offlineBlockReason(action), 'error')
    return 'busy'
  }
  busyGames.add(uuid)
  // Removing or replacing files under a running game leaves a half-deleted
  // install; a server-queued command gets `busy` and is retried later.
  if ((action === 'update' || action === 'uninstall') && (await launchRecovery.isRunning(uuid))) {
    busyGames.delete(uuid)
    setStatus('That game is running. Close it before you update or uninstall it.', 'error')
    return 'busy'
  }
  const operationAuth = auth
  const operationEpoch = connectionEpoch
  const api = createDesktopApi(operationAuth)
  let outcome: 'ok' | 'busy' | 'error' = 'ok'
  try {
    if (action === 'download') {
      setGameActivity(uuid, 'Downloading…')
      const versionChoice = options.kind
        ? { kind: options.kind, versionUuid: options.versionUuid }
        : await pickDownloadVersion(api, uuid)
      if (versionChoice === null) {
        setStatus('Download canceled.', 'info')
        return 'ok'
      }
      await kickoffDownload(api, operationAuth, registry, uuid, {
        kind: versionChoice.kind,
        versionUuid: versionChoice.versionUuid,
        onProgress: ({ bytesReceived, totalBytes }) => {
          if (totalBytes) {
            const percent = Math.round((bytesReceived / totalBytes) * 100)
            setGameActivity(uuid, `Downloading… ${percent}%`)
          } else {
            setGameActivity(uuid, `Downloading… ${bytesReceived} bytes`)
          }
        },
      })
      setStatus(`Downloaded ${uuid}.`, 'success')
    } else if (action === 'install') {
      const operationId = crypto.randomUUID()
      archiveInstallOperations.set(uuid, operationId)
      setGameActivity(uuid, 'Extracting… 0%')
      renderLibrary()
      await kickoffInstall(registry, uuid, {
        operationId,
        onProgress: ({ bytes_extracted, total_bytes }) => {
          const percent =
            total_bytes > 0 ? Math.min(100, Math.round((bytes_extracted / total_bytes) * 100)) : 100
          setGameActivity(uuid, `Extracting… ${percent}%`)
        },
      })
      setStatus(`Installed ${uuid}.`, 'success')
      await offerRedists(uuid)
    } else if (action === 'update') {
      setGameActivity(uuid, 'Updating…')
      await kickoffUpdate(api, operationAuth, registry, uuid, {
        kind: options.kind,
        versionUuid: options.versionUuid,
        onProgress: ({ bytesReceived, totalBytes }) => {
          if (totalBytes) {
            const percent = Math.round((bytesReceived / totalBytes) * 100)
            setGameActivity(uuid, `Updating… ${percent}%`)
          } else {
            setGameActivity(uuid, `Updating… ${bytesReceived} bytes`)
          }
        },
      })
      setStatus(`Updated ${uuid}.`, 'success')
    } else if (action === 'uninstall') {
      setGameActivity(uuid, 'Removing local files…')
      const deleteSaves = options.uninstall === 'delete'
      const keepSaves = deleteSaves
        ? []
        : (options.keepSaves ?? (await knownInFolderSaves(api, uuid)))
      await kickoffUninstall(registry, uuid, { keepSaves, deleteSaves })
      setStatus(
        deleteSaves
          ? `Uninstalled ${uuid} and deleted its saves.`
          : keepSaves.length
            ? `Uninstalled ${uuid}. Its saves were kept and come back if you install it again.`
            : `Uninstalled ${uuid}.`,
        'success',
      )
    }
  } catch (error) {
    outcome = 'error'
    const message = formatDesktopApiError(error)
    if (action === 'install' && message.toLowerCase().includes('extraction canceled')) {
      setGameActivity(uuid, 'Install canceled; previous files are unchanged.')
      setStatus('Install canceled; the previous install was preserved.', 'info')
    } else {
      setGameActivity(uuid, `Error: ${message}`)
      setStatus(message, 'error')
    }
  } finally {
    busyGames.delete(uuid)
    archiveInstallOperations.delete(uuid)
    let latestInstalls: Awaited<ReturnType<typeof loadInstallsFromDisk>> | null = null
    try {
      latestInstalls = await loadInstallsFromDisk()
    } catch {
      // Keep the last known local install index; failed reads do not promote titles.
    }
    if (operationEpoch === connectionEpoch && latestInstalls) localInstalls = latestInstalls
    if (operationEpoch === connectionEpoch && outcome === 'ok') {
      setGameActivity(uuid, '')
    }
    const current = () => operationEpoch === connectionEpoch && connectionMode === 'online'
    if (current() && outcome === 'ok' && latestInstalls) {
      const revision = ++catalogRevision
      const metadataCurrent = () => current() && revision === catalogRevision
      try {
        const installed = await readInstalledShelf(
          api,
          latestInstalls,
          (id) => canLaunchGame(registry.get(id)),
          libraryPreviewGames,
          metadataCurrent,
        )
        if (metadataCurrent()) {
          await saveOfflineInstalledShelf(
            {
              serverUrl: operationAuth.getBaseUrl(),
              accountId: verifiedAccountId,
              deviceId: getOrCreateDeviceId(),
              token: operationAuth.getToken()!,
            },
            installed,
            localStorage,
            metadataCurrent,
          )
        }
        if (metadataCurrent())
          libraryGames = [
            ...new Map(
              [...libraryPreviewGames, ...installed].map((game) => [game.uuid, game]),
            ).values(),
          ]
      } catch {
        if (metadataCurrent())
          setStatus(
            `${action === 'install' ? 'Installed locally' : 'Local operation completed'}; offline shelf refresh unavailable. Previous cached titles are preserved. Reconnect to refresh.`,
            'info',
          )
      }
    }
    if (current()) {
      await syncLifecycleRegistryToServer(
        operationAuth,
        registry
          .snapshot()
          .filter((row) => libraryGames.some((game) => game.uuid === row.gameUuid)),
      )
    }
    if (operationEpoch === connectionEpoch) renderLibrary()
  }
  return outcome
}
function handleLibraryClick(event: Event): void {
  const target = event.target
  if (!(target instanceof HTMLButtonElement)) {
    return
  }
  const action = target.dataset.action
  const uuid = target.dataset.uuid
  if (!action || !uuid || !lifecycle) {
    return
  }
  if (action === 'reveal_path') {
    void runRevealInstallAction(uuid)
    return
  }
  if (action === 'cancel_install') {
    const operationId = archiveInstallOperations.get(uuid)
    if (operationId) {
      void cancelInstallArchive(operationId)
        .then((cancelled) => {
          if (cancelled) setGameActivity(uuid, 'Canceling extraction…')
        })
        .catch((error) => {
          setStatus(formatDesktopApiError(error), 'error')
        })
    }
    return
  }
  if (action === 'play') {
    void (async () => {
      try {
        await runPlayAction(uuid)
      } catch (error) {
        const install = (await loadInstallsFromDisk().catch(() => null))?.[uuid]
        const message = await explainFailedStart(
          uuid,
          install,
          formatDesktopApiError(error),
          hasRuntimes(uuid),
        )
        setGameActivity(uuid, `Did not start. ${message}`)
        renderLibrary()
        setStatus(message, 'error')
      }
    })()
    return
  }
  if (action === 'check_up') {
    void runCheckUp(uuid).catch((error) => setStatus(formatDesktopApiError(error), 'error'))
    return
  }
  if (action === 'port_install' || action === 'port_play' || action === 'port_remove') {
    void runPortAction(action, uuid).catch((error) => {
      const message = formatDesktopApiError(error)
      setGameActivity(uuid, `Error: ${message}`)
      renderLibrary()
      setStatus(message, 'error')
    })
    return
  }
  if (action === 'redist_install') {
    void runRedistInstall(uuid)
    return
  }
  if (action === 'save_sync' || action === 'save_keep_local' || action === 'save_use_server') {
    void runSaveSync(
      uuid,
      action === 'save_keep_local'
        ? 'keep_local'
        : action === 'save_use_server'
          ? 'use_server'
          : undefined,
    )
    return
  }
  if (action === 'sideload') {
    void (async () => {
      if (busyGames.has(uuid)) return
      busyGames.add(uuid)
      try {
        const game = libraryGames.find((item) => item.uuid === uuid)
        const name = typeof game?.name === 'string' && game.name ? game.name : 'this game'
        const registry = await ensureLifecycleRegistry()
        const next = await registerSideload(registry, uuid, name)
        if (next === null) {
          setStatus('No folder chosen.', 'info')
          return
        }
        localInstalls = await loadInstallsFromDisk()
        setGameActivity(uuid, 'Registered your installed folder.')
        setStatus(`${name} is ready to play from the folder you picked.`, 'success')
      } catch (error) {
        const message = formatDesktopApiError(error)
        setGameActivity(uuid, `Error: ${message}`)
        setStatus(message, 'error')
      } finally {
        busyGames.delete(uuid)
        renderLibrary()
      }
    })()
    return
  }
  if (action === 'apply_mods') {
    void (async () => {
      try {
        await runApplyModPackAction(uuid)
      } catch (error) {
        const message = formatDesktopApiError(error)
        setGameActivity(uuid, `Error: ${message}`)
        renderLibrary()
        setStatus(message, 'error')
      }
    })()
    return
  }
  if (
    action !== 'download' &&
    action !== 'install' &&
    action !== 'update' &&
    action !== 'uninstall'
  ) {
    return
  }
  void (async () => {
    try {
      if (action === 'uninstall') {
        if (busyGames.has(uuid)) return
        if (localInstalls[uuid]?.sideloaded) {
          // Nothing is deleted, so there is nothing to confirm or keep.
          await runGameAction(action, uuid)
          localInstalls = await loadInstallsFromDisk()
          setStatus('Folder removed from the list. Its files were not touched.', 'info')
          renderLibrary()
          return
        }
        const keepSaves = await knownInFolderSaves(createDesktopApi(auth), uuid)
        const game = libraryGames.find((item) => item.uuid === uuid)
        const name = typeof game?.name === 'string' ? game.name : uuid
        const choice = await promptForUninstall(name, keepSaves)
        if (!choice) {
          setStatus('Uninstall canceled.', 'info')
          return
        }
        await runGameAction(action, uuid, { uninstall: choice, keepSaves })
        return
      }
      await runGameAction(action, uuid)
    } catch (error) {
      const message = formatDesktopApiError(error)
      setGameActivity(uuid, `Error: ${message}`)
      renderLibrary()
      setStatus(message, 'error')
    }
  })()
}
function bindElements(root: HTMLElement): void {
  els = {
    baseUrl: root.querySelector('#base-url')!,
    token: root.querySelector('#token')!,
    connectBtn: root.querySelector('#connect-btn')!,
    status: root.querySelector('#status')!,
    authSummary: root.querySelector('#auth-summary')!,
    library: root.querySelector('#library')!,
    lifecyclePanel: root.querySelector('#lifecycle-panel')!,
  }
}
/**
 * The "Trusted network shares" editor. The list is stored and enforced by the
 * native side; this only reads it into the box and sends edits back, showing the
 * native validation message (which names the entry that is not `\\server\share`).
 */
function bindTrustedShares(root: HTMLElement): void {
  const box = root.querySelector<HTMLTextAreaElement>('#trusted-shares')!
  const status = root.querySelector<HTMLElement>('#trusted-shares-status')!
  const saveBtn = root.querySelector<HTMLButtonElement>('#trusted-shares-save')!
  const show = (message: string, tone: 'info' | 'error' | 'success') => {
    if (status.textContent !== message) {
      status.textContent = message
    }
    status.dataset.tone = tone
  }
  void loadTrustedShares()
    .then((roots) => {
      box.value = formatTrustedShares(roots)
    })
    .catch((error) => {
      show(error instanceof Error ? error.message : String(error), 'error')
    })
  saveBtn.addEventListener('click', () => {
    saveBtn.disabled = true
    void saveTrustedShares(parseTrustedShares(box.value))
      .then((stored) => {
        box.value = formatTrustedShares(stored)
        show(
          stored.length
            ? `Saved ${stored.length} trusted network share${stored.length === 1 ? '' : 's'}.`
            : 'Saved. No network shares are trusted.',
          'success',
        )
      })
      .catch((error) => {
        show(error instanceof Error ? error.message : String(error), 'error')
      })
      .finally(() => {
        saveBtn.disabled = false
      })
  })
}
export async function mountApp(root: HTMLElement): Promise<void> {
  root.innerHTML = `
    <main class="shell">
      <header>
        <h1>Oneirodex Desktop</h1>
        <p class="muted">Connect to your server, preview library, and track local install state.</p>
      </header>
      <section class="panel">
        <h2>Connection</h2>
        <p id="auth-summary" class="muted"></p>
        <form id="connect-form" class="connect-form">
          <label>
            Server URL
            <input id="base-url" name="baseUrl" type="url" placeholder="https://oneirodex.example.com" autocomplete="url" />
          </label>
          <label>
            API token
            <input id="token" name="token" type="password" placeholder="gt_… (paste from Account → API tokens)" autocomplete="off" />
          </label>
          <button id="connect-btn" type="submit" class="primary">Connect</button>
          <button id="pair-btn" type="button" class="secondary">Pair with a code</button>
          <button id="forget-account-btn" type="button" class="secondary">Forget account and cached titles</button>
          <button id="open-library-btn" type="button" class="secondary">Open full library</button>
          <button id="friends-btn" type="button" class="secondary">Open friends window</button>
        </form>
        <div class="server-row">
          <label>
            Saved servers
            <select id="server-select" aria-label="Saved servers"></select>
          </label>
          <button id="server-switch" type="button" class="secondary">Switch</button>
          <button id="server-save" type="button" class="secondary">Save this server</button>
          <button id="server-remove" type="button" class="secondary">Remove</button>
          <p id="server-status" class="status" data-tone="info" role="status" aria-live="polite"></p>
        </div>
        <div id="pair-panel" class="pair-panel" hidden>
          <p class="pair-code-label">Pairing code</p>
          <p id="pair-code" class="pair-code"></p>
          <div id="pair-qr" class="pair-qr" aria-label="QR code of the pairing link"></div>
          <p id="pair-link" class="muted pair-link"></p>
          <p id="pair-status" class="status" data-tone="info" role="status" aria-live="polite"></p>
          <button id="pair-cancel" type="button" class="secondary">Cancel pairing</button>
        </div>
        <p class="muted">To switch accounts, enter the new server and token, then Connect, or pick a saved server and Switch. Forget removes this device’s saved credentials and cached titles; game files and saves stay on disk. Library and Friends windows have separate site sign-ins.</p>
        <p id="status" class="status" data-tone="info" role="status" aria-live="polite" aria-atomic="true"></p>
      </section>
      <section class="panel">
        <h2>Trusted network shares</h2>
        <p class="muted">Network folders that Show in Explorer may open when your server asks for them, one per line (for example the library root of a Windows-hosted server). Opening a network path makes Windows sign in to that computer, so a share is never opened unless it is listed here.</p>
        <label>
          Shares
          <textarea id="trusted-shares" rows="3" spellcheck="false" autocomplete="off" placeholder="&#92;&#92;nas&#92;roms"></textarea>
        </label>
        <button id="trusted-shares-save" type="button" class="secondary">Save shares</button>
        <p id="trusted-shares-status" class="status" data-tone="info" role="status" aria-live="polite" aria-atomic="true"></p>
      </section>
      <section class="panel">
        <h2>Steam library</h2>
        <p class="muted">Add the games installed here to Steam as non-Steam shortcuts with their cover art, so they show in Steam and in Big Picture or Game Mode. Starting one from Steam opens it through this app. Restart Steam afterward to see them.</p>
        <label class="checkbox-row">
          <input id="steam-sync-prune" type="checkbox" checked />
          Remove Oneirodex shortcuts for games no longer installed
        </label>
        <button id="steam-sync-btn" type="button" class="secondary">Add installed games to Steam</button>
        <p id="steam-sync-status" class="status" data-tone="info" role="status" aria-live="polite" aria-atomic="true"></p>
      </section>
      <section class="panel">
        <h2>Stream to Moonlight</h2>
        <p class="muted">If this computer streams with Apollo or Sunshine, publish the games installed here as Moonlight apps. Apollo gives each client its own virtual display at the client's resolution. Starting a game from Moonlight opens it through this app. Restart Apollo or Sunshine afterward.</p>
        <p id="stream-hosts" class="muted"></p>
        <label class="checkbox-row">
          <input id="stream-sync-prune" type="checkbox" checked />
          Remove Oneirodex apps for games no longer installed
        </label>
        <button id="stream-sync-btn" type="button" class="secondary">Publish installed games to Moonlight</button>
        <p id="stream-sync-status" class="status" data-tone="info" role="status" aria-live="polite" aria-atomic="true"></p>
      </section>
      <section class="panel">
        <h2>Installed games · Library preview</h2>
        <div id="library"></div>
        <p class="muted">Downloads and cut-off installs that no game needs can be cleared. You choose what goes; saves are never ticked for you.</p>
        <button id="clean-up-btn" type="button" class="secondary">Clear leftover files…</button>
      </section>
      <section class="panel">
        <h2>Lifecycle registry</h2>
        <div id="lifecycle-panel"></div>
      </section>
    </main>
  `
  bindElements(root)
  launchRecovery.onUnavailable((game) => {
    setStatus(
      `Playtime reporting for ${game} is unavailable. Local Play and Reveal remain usable.`,
      'info',
    )
  })
  root.querySelector('#connect-form')!.addEventListener('submit', (event) => {
    event.preventDefault()
    void handleConnect()
  })
  root.querySelector('#forget-account-btn')!.addEventListener('click', () => {
    void forgetAccount()
  })
  root.querySelector('#friends-btn')!.addEventListener('click', () => {
    // Prefer the visible Server URL field — Friends must not require Connect,
    // and must not keep a stale auth base after the user edits the form.
    const base = normalizeBaseUrl(resolveFriendsBaseUrl(els.baseUrl.value, auth.getBaseUrl()))
    const blocked = friendsOpenBlockedReason(base)
    if (blocked) {
      console.warn('[friends]', blocked)
      setStatus(blocked, 'error')
      return
    }
    // The Friends window signs in with the site account — same plain-http rule.
    const serverCheck = checkServerUrl(base)
    if (!serverCheck.ok) {
      setStatus(serverCheck.message, 'error')
      return
    }
    void openSocialCompanionWindow(base, lastPlayedGameUuid)
      .then((how) => {
        const { message, tone } = friendsOpenStatus(how, connectionMode)
        setStatus(message, tone)
      })
      .catch((err) => {
        const message = err instanceof Error ? err.message : 'Could not open Friends window'
        console.error('[friends]', message, err)
        setStatus(message, 'error')
      })
  })
  root.querySelector('#open-library-btn')!.addEventListener('click', () => {
    const base = normalizeBaseUrl(els.baseUrl.value)
    if (!base) {
      setStatus('Enter a Server URL before opening the full library.', 'error')
      return
    }
    const serverCheck = checkServerUrl(base)
    if (!serverCheck.ok) {
      setStatus(serverCheck.message, 'error')
      return
    }
    void openFullLibraryWindow(base)
      .then((how) => {
        setStatus(
          how === 'focused'
            ? 'Full library window focused.'
            : 'Full library opened — sign in if prompted.',
          'info',
        )
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : 'Could not open full library'
        console.error('[library]', message, error)
        setStatus(message, 'error')
      })
  })
  root.querySelector('#clean-up-btn')!.addEventListener('click', () => {
    if (!isTauriRuntime()) {
      setStatus('Clearing files works only in the desktop app.', 'error')
      return
    }
    void showCleanUp({ games: libraryGames, list: listLeftovers, clear: clearLeftovers })
  })
  bindTrustedShares(root)
  bindServersPanel(root, {
    current: () => ({ baseUrl: auth.getBaseUrl() || '', token: auth.getToken() || '' }),
    connect: (base, token) => {
      els.baseUrl.value = base
      els.token.value = token
      void handleConnect()
    },
  })
  bindPairingPanel(root, {
    baseUrl: () => {
      const base = normalizeBaseUrl(els.baseUrl.value)
      return base && checkServerUrl(base).ok ? base : ''
    },
    deviceName: () => `Companion on ${navigator.platform || 'this computer'}`.slice(0, 100),
    onPaired: (base, token) => {
      els.baseUrl.value = base
      els.token.value = token
      void handleConnect()
    },
  })
  const installedForHosts = () =>
    Object.keys(localInstalls).flatMap((uuid) => {
      if (!lifecycle || !canLaunchGame(lifecycle.get(uuid))) return []
      const name = libraryGames.find((game) => game.uuid === uuid)?.name
      return name ? [{ uuid, name }] : []
    })
  bindStreamAppsPanel(root, { installedGames: installedForHosts })
  bindSteamShortcutsPanel(root, {
    installedGames: installedForHosts,
    loadArtwork: async (uuid) => {
      if (!sessionActive) return null
      const details = await createDesktopApi(auth).game.details(uuid)
      const text = (value: unknown) => (typeof value === 'string' ? value : null)
      const base = auth.getBaseUrl()
      const token = auth.getToken()
      return {
        portrait: await fetchServerImage(base, token, text(details.cover_url)),
        hero: await fetchServerImage(base, token, text(details.backdrop_url)),
      }
    },
  })
  els.library.addEventListener('click', handleLibraryClick)
  els.lifecyclePanel.addEventListener('click', handleLibraryClick)
  await ensureLifecycleRegistry()
  await hydrateFromDisk()
  try {
    localInstalls = await loadInstallsFromDisk()
    const token = auth.getToken()
    if (token) {
      const shelf = await loadVerifiedOfflineShelf(auth.getBaseUrl(), token)
      libraryGames = shelf?.games ?? []
      localInstalls = shelf?.installs ?? {}
      verifiedAccountId = shelf?.accountId ?? ''
      if (libraryGames.length > 0) {
        sessionActive = true
        setConnectionMode('offline')
        renderAuthSummary()
        setStatus(
          'Offline Installed shelf loaded from this previously verified account and device.',
          'info',
        )
      }
    }
  } catch {
    localInstalls = {}
  }
  renderLibrary()
  void startLaunchLinks((uuid) => void handleLaunchLink(uuid)).catch((error) => {
    console.warn('[launch-links]', error)
  })
  // Keep a hydrate failure (refused saved URL, keyring error) on screen.
  if (els.status.dataset.tone !== 'error' && !sessionActive) {
    setStatus('Enter credentials and click Connect.', 'info')
  }
}
