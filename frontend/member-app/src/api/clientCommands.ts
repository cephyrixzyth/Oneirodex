import { deleteJson, getJson, postJson } from './client'

export const COMPANION_QUEUE_CHANGED_EVENT = 'od:companion-queue-changed'

export type CompanionTarget = { device_id: string; device_name?: string; online?: boolean }

export type CommandStatus = {
  id: string
  action: string
  status: string
  game_name?: string | null
  target_device_id?: string
  retry_at?: string | null
  attempts?: number | null
  /** Why a failed command stopped: the companion's last outcome. */
  result?: string | null
}

export async function fetchCompanionQueue(
  gameUuid?: string,
  signal?: AbortSignal,
): Promise<CommandStatus[]> {
  const path = gameUuid
    ? '/api/client/capabilities?command_game=' + encodeURIComponent(gameUuid)
    : '/api/client/queue'
  const result = await getJson(path, { label: 'companion queue', signal })
  return Array.isArray(result?.commands) ? result.commands : []
}

export async function cancelCompanionCommand(commandId: string) {
  await deleteJson('/api/client/queue/' + encodeURIComponent(commandId), undefined, {
    label: 'cancel companion command',
  })
}

/** Put a failed command back in the queue for the same device. */
export async function retryCompanionCommand(commandId: string) {
  await postJson('/api/client/queue/' + encodeURIComponent(commandId) + '/retry', undefined, {
    label: 'retry companion command',
  })
}

export async function fetchCompanionDevices(signal?: AbortSignal): Promise<CompanionTarget[]> {
  const result = await getJson('/api/client/capabilities?include_devices=1', {
    label: 'companion devices',
    signal,
  })
  return Array.isArray(result?.devices) ? result.devices : []
}

async function selectCompanion(): Promise<string | undefined> {
  const devices = await fetchCompanionDevices()
  if (devices.length === 0)
    throw new Error('Connect a full Oneirodex companion to queue a command.')
  if (devices.length === 1 && devices[0]?.online !== false) return devices[0]?.device_id
  const dialog = document.createElement('dialog')
  dialog.className = 'od-dialog'
  const heading = document.createElement('h2')
  heading.textContent = 'Choose a companion'
  const form = document.createElement('form')
  form.method = 'dialog'
  const select = document.createElement('select')
  select.setAttribute('aria-label', 'Companion device')
  const defaultDevice = devices.find((device) => device.online) ?? devices[0]
  for (const device of devices) {
    const option = document.createElement('option')
    option.value = device.device_id
    const online = device.online === false ? 'Offline' : 'Online'
    option.textContent = `${device.device_name || 'Companion'} · ${device.device_id.slice(-8)} · ${online}`
    option.selected = device === defaultDevice
    select.append(option)
  }
  const confirm = document.createElement('button')
  confirm.className = 'od-cbtn'
  confirm.value = 'continue'
  confirm.textContent = 'Queue on this device'
  const cancel = document.createElement('button')
  cancel.className = 'od-cbtn'
  cancel.value = 'cancel'
  cancel.textContent = 'Cancel'
  form.append(select, confirm, cancel)
  dialog.append(heading, form)
  document.body.append(dialog)
  return new Promise((resolve, reject) => {
    dialog.addEventListener(
      'close',
      () => {
        const id = select.value
        dialog.remove()
        if (dialog.returnValue === 'continue') resolve(id)
        else reject(new Error('Command canceled.'))
      },
      { once: true },
    )
    dialog.showModal()
  })
}

/**
 * Queue Install / Update / Uninstall / Apply patch / Open path for the desktop companion.
 * @param {string} gameUuid
 * @param {'install' | 'update' | 'uninstall' | 'apply_patch' | 'apply_mod_pack' | 'open_path' | 'download'} action
 * @param {{ kind?: 'base' | 'update' | 'extra', versionUuid?: string, path?: string, select?: boolean }} [options]
 */
export async function queueClientCommand(gameUuid: any, action: any, options: LooseProps = {}) {
  const body: LooseProps = { game_uuid: gameUuid || '', action }
  const target = options.targetDeviceId || (await selectCompanion())
  if (target) body.target_device_id = target
  if (options.kind) {
    body.kind = options.kind
  }
  if (options.versionUuid) {
    body.version_uuid = options.versionUuid
  }
  if (options.path) {
    body.path = options.path
  }
  if (options.select != null) {
    body.select = Boolean(options.select)
  }
  const result = await postJson('/api/client/commands', body, { label: 'client/commands' })
  window.dispatchEvent(new CustomEvent(COMPANION_QUEUE_CHANGED_EVENT, { detail: gameUuid }))
  return result ?? {}
}
