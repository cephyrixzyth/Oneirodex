import { useEffect, useState, type FormEvent } from 'react'
import { Button } from '@oneirodex/ui'
import {
  chooseSave,
  fetchSaveOverview,
  removePlaythrough,
  restoreFromTimeline,
  slotLabel,
  startPlaythrough,
  updatePlaythrough,
  type SaveChoice,
  type SaveChoiceSide,
  type SavePlaythrough,
  type SaveTimelineEntry,
} from '../api/saves'
import { formatRelativeTime } from '../utils/formatRelativeTime'
import { showToast } from '../utils/toast'
import { formatSaveSize } from './SaveHistoryDialog'
import './SavedStatesPanel.css'

const SHORT_LIST = 6

function entryLabel(entry: SaveTimelineEntry): string {
  if (entry.kind === 'pc') return 'PC save'
  if (entry.kind === 'retroarch') return entry.path?.split('/').pop() || 'RetroArch save'
  return slotLabel(entry.slot_name ?? '')
}

function playedLabel(seconds: number | null): string {
  if (!seconds) return ''
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min played`
  return `${(seconds / 3600).toFixed(1)} h played`
}

function details(side: { at: string | null; size_bytes: number; played_seconds: number | null }) {
  return [
    side.at ? formatRelativeTime(side.at) : 'Unknown time',
    formatSaveSize(side.size_bytes),
    playedLabel(side.played_seconds),
  ]
    .filter(Boolean)
    .join(' · ')
}

function Side({ title, side }: { title: string; side: SaveChoiceSide }) {
  return (
    <div className="od-save-choice__side">
      <strong>{title}</strong>
      <span className="od-saved-states__when">{details(side)}</span>
    </div>
  )
}

/**
 * Game details: every save kept for this game, whichever device it came from,
 * the choice when a device and the library disagree, and the playthrough
 * switcher. Renders nothing for a game without saves.
 */
export function SaveTimelinePanel({
  gameUuid,
  onChanged,
}: {
  gameUuid: string
  /** Called after a change that moves the current saves. */
  onChanged?: () => void
}) {
  const [entries, setEntries] = useState<SaveTimelineEntry[]>([])
  const [choices, setChoices] = useState<SaveChoice[]>([])
  const [runs, setRuns] = useState<SavePlaythrough[]>([])
  const [showAll, setShowAll] = useState(false)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const [deleting, setDeleting] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetchSaveOverview(gameUuid, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return
        setEntries(data.entries)
        setChoices(data.choices)
        setRuns(data.playthroughs)
      })
      // The section is an extra; the saves above report their own errors.
      .catch(() => {})
    return () => controller.abort()
  }, [gameUuid, reloadTick])

  async function run(action: () => Promise<unknown>, done: string) {
    if (busy) return
    setBusy(true)
    try {
      await action()
      showToast(done, 'success')
      setNaming(false)
      setName('')
      setDeleting(null)
      onChanged?.()
    } catch (err) {
      showToast((err as Error)?.message || 'That did not work. Try again.', 'error')
    } finally {
      setBusy(false)
      setReloadTick((n) => n + 1)
    }
  }

  if (entries.length === 0 && runs.length === 0) return null

  const shown = showAll ? entries : entries.slice(0, SHORT_LIST)
  const canFork = entries.some((entry) => entry.kind === 'battery' || entry.kind === 'state')

  function handleStart(event: FormEvent) {
    event.preventDefault()
    const wanted = name.trim()
    if (wanted) {
      run(() => startPlaythrough(gameUuid, wanted), `Started ${wanted}. You are playing it now.`)
    }
  }

  return (
    <section
      className="od-details-page__section od-save-timeline"
      id="save-timeline"
      aria-labelledby="save-timeline-head"
    >
      <h2 id="save-timeline-head">Save timeline</h2>

      {choices.map((choice) => (
        <div
          key={choice.file_id}
          className="od-save-choice"
          role="group"
          aria-label="Two saves, pick one"
        >
          <h3 className="od-saved-states__subhead">Two saves, pick one</h3>
          <p className="od-saved-states__lede">
            A device and Oneirodex both had a battery save for this game. Nothing was replaced. The
            save you do not pick is kept as an earlier version.
          </p>
          <div className="od-save-choice__sides">
            <Side title={`On ${choice.device.device || 'your device'}`} side={choice.device} />
            <Side title="In Oneirodex" side={choice.library} />
          </div>
          <div className="od-saved-states__actions od-saved-states__actions--wrap">
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={busy}
              onClick={() =>
                run(() => chooseSave(choice.file_id, 'device'), "The device's save is used now")
              }
            >
              Use the device&rsquo;s
            </Button>
            <Button
              type="button"
              size="sm"
              variant="primary"
              disabled={busy}
              onClick={() =>
                run(
                  () => chooseSave(choice.file_id, 'library'),
                  'The device gets this save on its next sync',
                )
              }
            >
              Use Oneirodex&rsquo;s
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                run(() => chooseSave(choice.file_id, 'both'), 'Both saves are kept apart')
              }
            >
              Keep both apart
            </Button>
          </div>
        </div>
      ))}

      {runs.length > 0 || canFork ? (
        <div className="od-save-runs">
          <h3 className="od-saved-states__subhead">Playthroughs</h3>
          {runs.length === 0 ? (
            <p className="od-saved-states__lede">
              Try another route without losing this one. A new playthrough starts from your current
              save, and you can switch between them.
            </p>
          ) : (
            <ul className="od-saved-states__list">
              {runs.map((row) => (
                <li
                  key={row.id}
                  className="od-saved-states__row"
                  aria-current={row.active || undefined}
                >
                  <span className="od-saved-states__meta">
                    <strong className="od-saved-states__name">{row.name}</strong>
                    <span className="od-saved-states__when">
                      {[row.active ? 'Playing now' : '', row.pinned ? 'Pinned' : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <span className="od-saved-states__actions od-saved-states__actions--wrap">
                    {!row.active ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        disabled={busy}
                        aria-label={`Switch to ${row.name}`}
                        onClick={() =>
                          run(
                            () => updatePlaythrough(gameUuid, row.id, { active: true }),
                            `Switched to ${row.name}`,
                          )
                        }
                      >
                        Switch
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      aria-label={`${row.pinned ? 'Unpin' : 'Pin'} ${row.name}`}
                      onClick={() =>
                        run(
                          () => updatePlaythrough(gameUuid, row.id, { pinned: !row.pinned }),
                          row.pinned ? `Unpinned ${row.name}` : `Pinned ${row.name}`,
                        )
                      }
                    >
                      {row.pinned ? 'Unpin' : 'Pin'}
                    </Button>
                    {!row.active && !row.pinned ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        aria-label={
                          deleting === row.id
                            ? `Delete ${row.name} and its saves`
                            : `Delete ${row.name}`
                        }
                        onClick={() =>
                          deleting === row.id
                            ? run(() => removePlaythrough(gameUuid, row.id), `Deleted ${row.name}`)
                            : setDeleting(row.id)
                        }
                      >
                        {deleting === row.id ? 'Delete it and its saves?' : 'Delete'}
                      </Button>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {naming ? (
            <form className="od-save-runs__form" onSubmit={handleStart}>
              <label>
                <span className="visually-hidden">Name of the new playthrough</span>
                <input
                  className="od-input"
                  value={name}
                  maxLength={60}
                  autoFocus
                  placeholder="No deaths"
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <Button
                type="submit"
                size="sm"
                variant="primary"
                disabled={busy || name.trim() === ''}
              >
                Start
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setNaming(false)}>
                Cancel
              </Button>
            </form>
          ) : canFork ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="od-save-runs__new"
              onClick={() => setNaming(true)}
            >
              New playthrough
            </Button>
          ) : null}
        </div>
      ) : null}

      {entries.length > 0 ? (
        <>
          <h3 className="od-saved-states__subhead">All kept saves</h3>
          <ol className="od-saved-states__list">
            {shown.map((entry) => {
              const label = entryLabel(entry)
              const restorable = !entry.current && entry.kind !== 'pc'
              return (
                <li
                  key={`${entry.kind}-${entry.slot_name ?? entry.path ?? ''}-${entry.at}-${entry.version_id ?? entry.version ?? entry.revision}`}
                  className="od-saved-states__row"
                >
                  <span className="od-saved-states__meta">
                    <strong className="od-saved-states__name">{label}</strong>
                    <span className="od-saved-states__when">
                      {[details(entry), entry.device, entry.current ? 'Current' : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  {restorable ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      aria-label={`Restore ${label} from ${entry.at ? formatRelativeTime(entry.at) : 'an unknown time'}`}
                      onClick={() =>
                        run(
                          () => restoreFromTimeline(gameUuid, entry),
                          `Restored ${label}. The save it replaced is kept.`,
                        )
                      }
                    >
                      Restore
                    </Button>
                  ) : null}
                </li>
              )
            })}
          </ol>
          {entries.length > SHORT_LIST ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="od-save-runs__new"
              aria-expanded={showAll}
              onClick={() => setShowAll((open) => !open)}
            >
              {showAll ? 'Show fewer' : `Show all ${entries.length}`}
            </Button>
          ) : null}
        </>
      ) : null}
    </section>
  )
}
