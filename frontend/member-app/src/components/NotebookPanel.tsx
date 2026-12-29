import { useState, type FormEvent } from 'react'
import { Button, useResource } from '@oneirodex/ui'
import { fetchNotebook, saveNotebook, type ChecklistItem, type Notebook } from '../api/playing'
import { useAction } from '../pages/household/useAction'
import { PageStatus } from './PageStatus'
import './ThingFields.css'
import './NotebookPanel.css'

function Checklist({ items }: { items: ChecklistItem[] }) {
  return (
    <ul className="od-notebook__items">
      {items.map((item, index) => (
        <li key={index}>
          {item.done ? '✓' : '○'} {item.text}
          {item.done ? <span className="visually-hidden"> (done)</span> : null}
        </li>
      ))}
    </ul>
  )
}

/** What I wrote: the text has a Save button, everything else saves as it changes. */
function MyNotes({
  gameUuid,
  notes,
  reload,
}: {
  gameUuid: string
  notes: Notebook
  reload: () => unknown
}) {
  const [text, setText] = useState(notes.text)
  const [line, setLine] = useState('')
  // Shown while they are being saved, so a tick does not jump back.
  const [saving, setSaving] = useState<ChecklistItem[] | null>(null)
  const { busy, failure, run } = useAction(reload)
  const items = saving ?? notes.items

  async function saveItems(next: ChecklistItem[]) {
    setSaving(next)
    const saved = await run(() => saveNotebook(gameUuid, { items: next }))
    setSaving(null)
    return saved
  }

  async function addLine(event: FormEvent) {
    event.preventDefault()
    if (await saveItems([...items, { text: line.trim(), done: false }])) setLine('')
  }

  return (
    <>
      <label className="od-notebook__text">
        <span className="visually-hidden">Your notes</span>
        <textarea
          rows={6}
          maxLength={20000}
          value={text}
          placeholder="Passwords, where you are, what to try next…"
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <div className="od-thing-actions">
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={busy || text.trim() === notes.text}
          onClick={() => void run(() => saveNotebook(gameUuid, { text }))}
        >
          Save notes
        </Button>
        <label className="od-notebook__share">
          <input
            type="checkbox"
            checked={notes.shared}
            disabled={busy}
            onChange={(event) =>
              void run(() => saveNotebook(gameUuid, { shared: event.target.checked }))
            }
          />
          Everyone here may read this
        </label>
      </div>
      <h3 className="od-notebook__heading">Checklist</h3>
      {items.length ? (
        <ul className="od-notebook__items">
          {items.map((item, index) => (
            <li key={index} className="od-notebook__item" data-done={item.done || undefined}>
              <label>
                <input
                  type="checkbox"
                  checked={item.done}
                  disabled={busy}
                  onChange={(event) =>
                    void saveItems(
                      items.map((row, at) =>
                        at === index ? { ...row, done: event.target.checked } : row,
                      ),
                    )
                  }
                />
                <span>{item.text}</span>
              </label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                aria-label={`Remove ${item.text}`}
                onClick={() => void saveItems(items.filter((_, at) => at !== index))}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <form className="od-thing-actions od-field-row" onSubmit={(event) => void addLine(event)}>
        <input
          type="text"
          maxLength={300}
          aria-label="New line"
          placeholder="Something to do or find"
          value={line}
          onChange={(event) => setLine(event.target.value)}
        />
        <Button type="submit" size="sm" disabled={busy || !line.trim()}>
          Add
        </Button>
      </form>
      <PageStatus inline error={failure} />
    </>
  )
}

/** Game details: this member's own notes and checklist, and those others shared. */
export function NotebookPanel({ gameUuid }: { gameUuid: string }) {
  const { data, loading, error, reload } = useResource(['notebook', gameUuid], ({ signal }) =>
    fetchNotebook(gameUuid, { signal }),
  )
  return (
    <section
      className="od-details-page__section od-notebook"
      id="notes"
      aria-labelledby="notes-head"
    >
      <h2 id="notes-head">Notes</h2>
      <PageStatus
        inline
        loading={loading}
        error={error}
        errorMessage="Could not read your notes."
        onRetry={reload}
      />
      {data ? (
        <>
          <MyNotes key={gameUuid} gameUuid={gameUuid} notes={data} reload={reload} />
          {data.others.map((other) => (
            <section key={other.name} className="od-notebook__other">
              <h3 className="od-notebook__heading">Notes from {other.name}</h3>
              {other.text ? <p className="od-notebook__shared">{other.text}</p> : null}
              <Checklist items={other.items} />
            </section>
          ))}
        </>
      ) : null}
    </section>
  )
}
