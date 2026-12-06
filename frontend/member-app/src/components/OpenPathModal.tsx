import { useEffect, useId, useRef, useState } from 'react'
import { showToast } from '../utils/toast'
import './OpenPathModal.css'
import { Button, Modal, errorFromResponse } from '@oneirodex/ui'

async function copyPath(path: any) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(path)
    return
  }
  const input = document.createElement('textarea')
  input.value = path
  input.setAttribute('readonly', '')
  input.style.position = 'fixed'
  input.style.left = '-9999px'
  document.body.appendChild(input)
  input.select()
  document.execCommand('copy')
  document.body.removeChild(input)
}

export function OpenPathModal({
  open,
  path = '',
  label = 'Path',
  gameUuid = '',
  matchReason = '',
  onClose,
}: LooseProps) {
  const titleId = useId()
  const closeRef = useRef<any>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<any>(null)

  const [folder, setFolder] = useState<string | null>(null)
  const [items, setItems] = useState<Array<{ name: string; isDir: boolean }>>([])
  const [folderError, setFolderError] = useState('')

  useEffect(() => {
    if (!open) {
      setFolder(null)
      setStatus(null)
    }
  }, [open])

  useEffect(() => {
    if (!open || !gameUuid || folder === null) return
    const controller = new AbortController()
    setBusy(true)
    setItems([])
    setFolderError('')
    fetch(
      `/api/games/${encodeURIComponent(gameUuid)}/folder?${new URLSearchParams({ path: folder })}`,
      {
        signal: controller.signal,
      },
    )
      .then(async (response) => {
        if (!response.ok) throw await errorFromResponse(response, 'Browse game folder')
        const data = await response.json()
        if (!controller.signal.aborted) setItems(data.items ?? data.data?.items ?? [])
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setFolderError(error instanceof Error ? error.message : 'Folder unavailable')
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false)
      })
    return () => controller.abort()
  }, [open, folder, gameUuid])

  if (!open || !path) return null

  async function handleCopy() {
    try {
      await copyPath(path)
      setStatus('Path copied to clipboard')
      showToast('Path copied to clipboard', 'success')
    } catch {
      setStatus('Unable to copy path')
      showToast('Unable to copy path', 'error')
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      labelledBy={titleId}
      className="od-open-path"
      panelClassName="od-open-path__panel"
      initialFocusRef={closeRef}
      lockScroll
    >
      <div className="od-open-path__toolbar">
        <h2 id={titleId} className="od-open-path__title">
          {label}
        </h2>
        <button
          ref={closeRef}
          type="button"
          className="od-open-path__close"
          onClick={onClose}
          aria-label="Close"
        >
          ×
        </button>
      </div>
      {matchReason ? (
        <p className="od-open-path__reason">
          <strong>Match reason:</strong> {matchReason}
        </p>
      ) : null}
      <p className="od-open-path__path">
        <code>{path}</code>
      </p>
      <div className="od-open-path__actions">
        <Button type="button" variant="primary" onClick={() => void handleCopy()}>
          Copy path
        </Button>
        {gameUuid && folder === null && (
          <Button type="button" onClick={() => setFolder('')}>
            Open in file explorer
          </Button>
        )}
      </div>
      {folder !== null && (
        <section aria-label="Game files">
          {folder && (
            <Button onClick={() => setFolder(folder.split('/').slice(0, -1).join('/'))}>
              Parent folder
            </Button>
          )}
          {folderError && <p role="alert">{folderError}</p>}
          {busy && <p role="status">Loading files…</p>}
          {!busy && !folderError && !items.length && <p>This folder is empty.</p>}
          <ul>
            {items.map((item) => (
              <li key={item.name}>
                {item.isDir ? (
                  <Button onClick={() => setFolder([folder, item.name].filter(Boolean).join('/'))}>
                    {item.name}
                  </Button>
                ) : (
                  item.name
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {status ? (
        <p className="od-open-path__status" role="status">
          {status}
        </p>
      ) : null}
    </Modal>
  )
}
