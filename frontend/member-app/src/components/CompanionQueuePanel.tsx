import { useEffect, useState } from 'react'
import { confirmAction } from '@oneirodex/ui'
import {
  cancelCompanionCommand,
  fetchCompanionQueue,
  type CommandStatus,
} from '../api/clientCommands'
import { PageStatus } from './PageStatus'

export function CompanionQueuePanel() {
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<CommandStatus[] | null>(null)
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
    return () => controller.abort()
  }, [open, attempt])

  function refresh() {
    setError(null)
    setAttempt((count) => count + 1)
  }

  async function cancel(row: CommandStatus) {
    setBusy(row.id)
    try {
      if (
        await confirmAction({
          title: 'Cancel this companion command?',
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

  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Companion queue</summary>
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
          <>
            <button type="button" className="od-cbtn" onClick={refresh}>
              Refresh queue
            </button>
            {rows.length ? (
              <ul>
                {rows.map((row) => (
                  <li key={row.id}>
                    {row.game_name || (row.action === 'open_path' ? 'Folder' : 'Unavailable title')}{' '}
                    · {row.action.replaceAll('_', ' ')} · {row.status.replaceAll('_', ' ')}
                    {row.target_device_id && ` · device ${row.target_device_id.slice(-8)}`}{' '}
                    {row.status === 'pending' && (
                      <button
                        type="button"
                        className="od-cbtn od-cbtn--danger"
                        disabled={busy !== null}
                        onClick={() => void cancel(row)}
                      >
                        Cancel pending command
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No companion commands are queued.</p>
            )}
          </>
        ))}
    </details>
  )
}
