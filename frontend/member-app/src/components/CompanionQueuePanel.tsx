import { useEffect, useState } from 'react'
import { confirmAction } from '@oneirodex/ui'
import {
  cancelCompanionCommand,
  fetchCompanionDevices,
  fetchCompanionQueue,
  retryCompanionCommand,
  type CommandStatus,
} from '../api/clientCommands'
import { PageStatus } from './PageStatus'
import './CompanionQueuePanel.css'

function rowTitle(row: CommandStatus) {
  return row.game_name || (row.action === 'open_path' ? 'Folder' : 'Unavailable title')
}

function failureReason(row: CommandStatus) {
  if (row.result === 'busy') return 'the companion stayed busy'
  if (row.result === 'error') return 'the companion reported an error'
  return row.result ? row.result.replaceAll('_', ' ') : 'unknown reason'
}

function statusLabel(row: CommandStatus) {
  if (row.status === 'failed') return `failed (${failureReason(row)})`
  if (row.status === 'pending' && row.retry_at) {
    const when = new Date(row.retry_at)
    if (!Number.isNaN(when.getTime()))
      return `retrying after ${when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
  }
  return row.status.replaceAll('_', ' ')
}

export function CompanionQueuePanel() {
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<CommandStatus[] | null>(null)
  const [deviceNames, setDeviceNames] = useState<Record<string, string>>({})
  const [error, setError] = useState<unknown>(null)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    fetchCompanionQueue(undefined, controller.signal)
      .then((commands) => {
        if (!controller.signal.aborted) setRows(commands)
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure)
      })
    // Names are a nicety: the queue still shows device ids without them.
    fetchCompanionDevices(controller.signal)
      .then((devices) => {
        if (controller.signal.aborted) return
        setDeviceNames(
          Object.fromEntries(
            devices
              .filter((device) => device.device_name)
              .map((device) => [device.device_id, device.device_name as string]),
          ),
        )
      })
      .catch(() => {})
    return () => controller.abort()
  }, [open, attempt])

  function refresh() {
    setError(null)
    setAttempt((count) => count + 1)
  }

  function deviceLabel(deviceId?: string) {
    if (!deviceId) return 'Any companion'
    return deviceNames[deviceId] || `Device ${deviceId.slice(-8)}`
  }

  async function cancel(row: CommandStatus) {
    setBusy(row.id)
    try {
      if (
        await confirmAction({
          title: 'Cancel this companion command?',
          body: `${rowTitle(row)} · ${row.action.replaceAll('_', ' ')} on ${deviceLabel(row.target_device_id)}`,
          confirmLabel: 'Cancel command',
        })
      ) {
        await cancelCompanionCommand(row.id)
        setRows((current) => current?.filter((item) => item.id !== row.id) ?? null)
        refresh()
      }
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(null)
    }
  }

  async function retry(row: CommandStatus) {
    setBusy(row.id)
    try {
      await retryCompanionCommand(row.id)
      refresh()
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(null)
    }
  }

  async function dismiss(row: CommandStatus) {
    setBusy(row.id)
    try {
      await cancelCompanionCommand(row.id)
      setRows((current) => current?.filter((item) => item.id !== row.id) ?? null)
    } catch (failure) {
      setError(failure)
    } finally {
      setBusy(null)
    }
  }

  return (
    <details className="od-companion-queue" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="od-companion-queue__summary">Companion queue</summary>
      {open &&
        (error || !rows ? (
          <PageStatus
            loading={!error}
            error={error}
            errorMessage={
              error instanceof Error ? error.message : 'Unable to load the companion queue.'
            }
            loadingMessage="Loading companion queue…"
            onRetry={refresh}
          />
        ) : (
          <div className="od-companion-queue__body">
            {rows.length ? (
              <ul className="od-companion-queue__list">
                {rows.map((row) => (
                  <li key={row.id} className="od-companion-queue__row">
                    <span className="od-companion-queue__title">{rowTitle(row)}</span>
                    <span className="od-companion-queue__meta">
                      {row.action.replaceAll('_', ' ')} · {statusLabel(row)} ·{' '}
                      {deviceLabel(row.target_device_id)}
                    </span>
                    {row.status === 'pending' && (
                      <button
                        type="button"
                        className="od-cbtn od-cbtn--danger od-companion-queue__cancel"
                        aria-label={`Cancel pending command for ${rowTitle(row)}`}
                        disabled={busy !== null}
                        onClick={() => void cancel(row)}
                      >
                        Cancel
                      </button>
                    )}
                    {row.status === 'failed' && (
                      <span className="od-companion-queue__actions">
                        <button
                          type="button"
                          className="od-cbtn"
                          aria-label={`Retry failed command for ${rowTitle(row)}`}
                          disabled={busy !== null}
                          onClick={() => void retry(row)}
                        >
                          Retry
                        </button>
                        <button
                          type="button"
                          className="od-cbtn"
                          aria-label={`Dismiss failed command for ${rowTitle(row)}`}
                          disabled={busy !== null}
                          onClick={() => void dismiss(row)}
                        >
                          Dismiss
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="od-companion-queue__empty">No companion commands are queued.</p>
            )}
            <button type="button" className="od-cbtn od-companion-queue__refresh" onClick={refresh}>
              Refresh
            </button>
          </div>
        ))}
    </details>
  )
}
