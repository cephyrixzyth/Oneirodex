import { useId, useRef, useState, type FormEvent } from 'react'
import { Modal } from '../Modal.js'
import {
  LAYOUT_NAME_MAX,
  exportLayouts,
  importLayouts,
  putLayout,
  readLayouts,
  writeLayouts,
  type BoardSnapshot,
  type NamedLayout,
} from './boardLayouts.js'

const FILE_MAX_BYTES = 512 * 1024

export type BoardTemplate = { id: string; label: string }

/**
 * Everything about a board's arrangements in one place: the built-in ones, the
 * ones saved by name, moving them between browsers, and quiet titles.
 */
export function BoardLayoutsDialog({
  open,
  onClose,
  boardId,
  storageKey,
  noun,
  templates = [],
  snapshot,
  quiet,
  onQuietChange,
  onTemplate,
  onApply,
}: {
  open: boolean
  onClose: () => void
  boardId: string
  storageKey: string
  noun: string
  templates?: BoardTemplate[]
  snapshot: () => BoardSnapshot
  quiet: boolean
  onQuietChange: (quiet: boolean) => void
  onTemplate: (id: string) => void
  onApply: (layout: BoardSnapshot) => void
}) {
  const [layouts, setLayouts] = useState<NamedLayout[]>(() => readLayouts(storageKey))
  const [name, setName] = useState('')
  const [notice, setNotice] = useState('')
  const fileRef = useRef<HTMLInputElement | null>(null)
  const titleId = useId()
  const trimmed = name.trim()
  const replaces = layouts.some((item) => item.name.toLowerCase() === trimmed.toLowerCase())

  function store(next: NamedLayout[], message: string) {
    if (!writeLayouts(storageKey, next)) {
      setNotice('This browser could not save the layout.')
      return false
    }
    setLayouts(next)
    setNotice(message)
    return true
  }

  function save(event: FormEvent) {
    event.preventDefault()
    if (!trimmed) return
    if (store(putLayout(layouts, { name: trimmed, ...snapshot() }), `Saved “${trimmed}”.`))
      setName('')
  }

  function download() {
    const url = URL.createObjectURL(
      new Blob([exportLayouts(boardId, layouts)], { type: 'application/json' }),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = `oneirodex-${boardId}-layouts.json`
    link.click()
    URL.revokeObjectURL(url)
    setNotice('Layouts exported.')
  }

  async function upload(file: File | undefined) {
    if (!file) return
    try {
      if (file.size > FILE_MAX_BYTES) throw new Error('That file is too large to be a layout.')
      const result = importLayouts(boardId, await file.text(), layouts)
      store(result.layouts, `Added ${result.added} layout${result.added === 1 ? '' : 's'}.`)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'That file could not be read.')
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      labelledBy={titleId}
      className="od-board-layouts"
      panelClassName="od-board-layouts__panel"
    >
      <header className="od-board-layouts__head">
        <h2 id={titleId}>Layouts</h2>
        <button type="button" className="od-cbtn" onClick={onClose}>
          Close
        </button>
      </header>

      {templates.length ? (
        <section aria-label="Built-in layouts">
          <h3>Built in</h3>
          <div className="od-board-layouts__row">
            {templates.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                className="od-cbtn"
                onClick={() => {
                  onTemplate(id)
                  setNotice(`Using “${label}”.`)
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <section aria-label="Saved layouts">
        <h3>Saved on this device</h3>
        {layouts.length ? (
          <ul className="od-board-layouts__list">
            {layouts.map((item) => (
              <li key={item.name}>
                <span>{item.name}</span>
                <button
                  type="button"
                  className="od-cbtn"
                  aria-label={`Use ${item.name}`}
                  onClick={() => {
                    onApply(item)
                    setNotice(`Using “${item.name}”.`)
                  }}
                >
                  Use
                </button>
                <button
                  type="button"
                  className="od-cbtn"
                  aria-label={`Delete ${item.name}`}
                  onClick={() =>
                    store(
                      layouts.filter((other) => other !== item),
                      `Deleted “${item.name}”.`,
                    )
                  }
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p>No saved layouts yet.</p>
        )}
        <form className="od-board-layouts__row" onSubmit={save}>
          <label>
            <span>Name for the current layout</span>
            <input
              className="od-input"
              value={name}
              maxLength={LAYOUT_NAME_MAX}
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <button type="submit" className="od-cbtn" disabled={!trimmed}>
            {trimmed && replaces ? 'Replace' : 'Save layout'}
          </button>
        </form>
        <div className="od-board-layouts__row">
          <button type="button" className="od-cbtn" disabled={!layouts.length} onClick={download}>
            Export
          </button>
          <button type="button" className="od-cbtn" onClick={() => fileRef.current?.click()}>
            Import
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            aria-label="Layout file"
            hidden
            onChange={(event) => {
              void upload(event.target.files?.[0])
              event.target.value = ''
            }}
          />
        </div>
      </section>

      <label className="od-board-layouts__check">
        <input
          type="checkbox"
          checked={quiet}
          onChange={(event) => onQuietChange(event.target.checked)}
        />
        Hide {noun} titles until I point at the {noun}
      </label>
      <p className="od-board-layouts__notice" role="status">
        {notice}
      </p>
    </Modal>
  )
}
