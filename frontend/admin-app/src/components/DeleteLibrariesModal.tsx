import { useEffect, useId, useMemo, useState } from 'react'
import { Button, Modal, PageStatus } from '@oneirodex/ui'
import { getJson, postJsonResult } from '../api/adminApi'
import { errorText } from '../utils/errorText'
import { showToast } from '../utils/toast'
import type { LibraryEditTarget } from './BatchLibraryEditModal'
import './DeleteLibrariesModal.css'

type Progress = {
  status?: string
  current?: number
  total?: number
  message?: string
  current_game?: string
  games_failed?: number
}

export function DeleteLibrariesModal({
  targets,
  onClose,
  onDeleted,
}: {
  targets: LibraryEditTarget[] | null
  onClose: () => void
  onDeleted: () => void
}) {
  const titleId = useId()
  const single = targets?.length === 1
  const expected = useMemo(() => {
    if (!targets?.length) return ''
    return single ? targets[0].name : `DELETE ${targets.length} LIBRARIES`
  }, [single, targets])
  const [typed, setTyped] = useState('')
  const [force, setForce] = useState(false)
  const [busy, setBusy] = useState(false)
  const [jobIds, setJobIds] = useState<string[]>([])
  const [progress, setProgress] = useState<Progress | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!jobIds.length) return undefined
    let disposed = false
    const sources: EventSource[] = []
    const timers = new Set<number>()
    const terminal = new Set<string>()
    const finish = (jobId: string, data: Progress) => {
      if (disposed) return
      setProgress(data)
      if (data.status === 'completed' || data.status === 'error') {
        if (terminal.has(jobId)) return
        terminal.add(jobId)
        if (data.status === 'completed') {
          showToast(
            data.message || 'Library deletion completed.',
            Number(data.games_failed) ? 'warn' : 'success',
          )
        } else {
          // The dialog closes once every job has ended, so the failure has to
          // outlive it.
          const message = data.message || 'Library deletion failed.'
          setError(message)
          showToast(message, 'error')
        }
        if (terminal.size === jobIds.length) {
          sources.forEach((source) => source.close())
          timers.forEach((timer) => window.clearTimeout(timer))
          setBusy(false)
          onDeleted()
        }
      }
    }
    const watch = (jobId: string) => {
      let timer: number | undefined
      let pollFallbackStarted = false
      let pollFailures = 0
      let source: EventSource | null = null
      const again = (delayMs: number) => {
        if (disposed || terminal.has(jobId)) return
        timer = window.setTimeout(() => void poll(), delayMs)
        timers.add(timer)
      }
      const poll = async () => {
        try {
          const data = await getJson(`/check_deletion_progress/${encodeURIComponent(jobId)}`)
          pollFailures = 0
          if (!disposed) setError('')
          if (data?.status !== 'not_found') finish(jobId, data)
          again(1000)
        } catch (cause) {
          if (disposed) return
          // The server job keeps running; stay busy so Confirm cannot resubmit
          // the batch, and keep trying with a growing pause.
          pollFailures += 1
          if (pollFailures > 10) {
            // Let the dialog be closed; Confirm stays off while jobs exist.
            setError('Lost contact with the server. Reload the page to see what was deleted.')
            setBusy(false)
            return
          }
          setError(
            `${errorText(cause) || 'Unable to read deletion progress.'} Still deleting; retrying…`,
          )
          again(Math.min(30_000, 1000 * 2 ** Math.min(pollFailures, 5)))
        }
      }
      const startPollingFallback = () => {
        if (disposed || pollFallbackStarted) return
        pollFallbackStarted = true
        void poll()
      }
      try {
        source = new EventSource(`/delete_library_progress/${encodeURIComponent(jobId)}`)
        sources.push(source)
        source.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data) as Progress
            if (data.status !== 'connected') finish(jobId, data)
          } catch {
            source?.close()
            source = null
            startPollingFallback()
          }
        }
        source.onerror = () => {
          source?.close()
          source = null
          startPollingFallback()
        }
        // Poll while the stream connects so a quiet EventSource cannot leave a
        // deletion job unobserved.
        startPollingFallback()
      } catch {
        startPollingFallback()
      }
    }
    jobIds.forEach(watch)
    return () => {
      disposed = true
      sources.forEach((source) => source.close())
      timers.forEach((timer) => window.clearTimeout(timer))
    }
  }, [jobIds, onDeleted])

  useEffect(() => {
    if (targets) {
      setTyped('')
      setForce(false)
      setBusy(false)
      setJobIds([])
      setProgress(null)
      setError('')
    }
  }, [targets])

  async function confirmDelete() {
    if (!targets?.length || busy) return
    setBusy(true)
    setError('')
    const forceConfirmed = force && !single
    try {
      const result = await postJsonResult('/api/admin/libraries/batch/delete', {
        library_uuids: targets.map((target) => target.uuid),
        force: forceConfirmed || Boolean(single),
        ...(!forceConfirmed && !single
          ? {
              confirm_names: Object.fromEntries(
                targets.map((target) => [target.uuid, target.name]),
              ),
            }
          : {}),
      })
      if (!result.ok)
        throw new Error(result.data?.error || result.data?.message || 'Unable to start deletion.')
      const jobs = Array.isArray(result.data?.jobs)
        ? result.data.jobs
        : Array.isArray(result.data?.results)
          ? result.data.results
          : []
      const ids = jobs
        .map((job: { job_id?: unknown }) => job?.job_id)
        .filter((jobId: unknown): jobId is string => typeof jobId === 'string' && Boolean(jobId))
      if (ids.length) {
        setJobIds(ids)
        showToast(
          result.data?.message || `Delete started for ${targets.length} libraries.`,
          'success',
        )
      } else {
        showToast(
          result.data?.message || `Delete started for ${targets.length} libraries.`,
          'success',
        )
        onDeleted()
      }
    } catch (cause) {
      setError(errorText(cause) || 'Unable to start deletion.')
      setBusy(false)
    }
  }

  if (!targets?.length) return null
  const valid = force && !single ? true : typed === expected
  return (
    <Modal
      open
      onClose={busy ? undefined : onClose}
      labelledBy={titleId}
      className="od-delete-libraries"
      panelClassName="od-delete-libraries__panel"
      closeOnEscape={!busy}
      closeOnBackdrop={!busy}
      lockScroll
    >
      <header className="od-delete-libraries__header">
        <div>
          <h2 id={titleId}>{single ? 'Delete library' : `Delete ${targets.length} libraries`}</h2>
          <p className="od-admin-lede">
            {single
              ? `Delete library “${targets[0].name}”? It and its games leave Oneirodex, and this cannot be undone. The files on disk stay.`
              : 'These libraries and their games leave Oneirodex, and this cannot be undone. The files on disk stay.'}
          </p>
        </div>
        <Button
          type="button"
          disabled={busy}
          onClick={onClose}
          aria-label="Close delete libraries dialog"
        >
          Close
        </Button>
      </header>
      {!single ? (
        <ul className="od-delete-libraries__targets">
          {targets.map((target) => (
            <li key={target.uuid}>{target.name}</li>
          ))}
        </ul>
      ) : null}
      {!single ? (
        <label className="od-delete-libraries__force">
          <input
            type="checkbox"
            checked={force}
            onChange={(event) => setForce(event.target.checked)}
            disabled={busy}
          />{' '}
          Skip typing the confirmation phrase
        </label>
      ) : null}
      {!(force && !single) ? (
        <label className="od-admin-field">
          Type <strong>{expected}</strong> to enable Confirm
          <input
            className="od-admin-input"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            disabled={busy}
            autoComplete="off"
          />
        </label>
      ) : null}
      {error ? <PageStatus error={error} errorMessage="Deletion failed." /> : null}
      {jobIds.length ? (
        <PageStatus announcement="status" className={'od-delete-libraries__progress'}>
          <p>{progress?.message || `Deleting libraries… (${jobIds.length} jobs)`}</p>
          {progress?.current_game ? (
            <p className="od-delete-libraries__current-game">{progress.current_game}</p>
          ) : null}
          {Number(progress?.total) > 0 ? (
            <progress value={Number(progress?.current) || 0} max={Number(progress?.total)} />
          ) : null}
        </PageStatus>
      ) : null}
      <footer className="od-delete-libraries__actions">
        <Button type="button" disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="danger"
          disabled={busy || !valid || jobIds.length > 0}
          onClick={() => void confirmDelete()}
        >
          {jobIds.length ? 'Deleting…' : busy ? 'Starting…' : 'Confirm Delete'}
        </Button>
      </footer>
    </Modal>
  )
}
