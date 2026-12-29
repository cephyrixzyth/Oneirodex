import { useState } from 'react'
import { Button, useResource } from '@oneirodex/ui'
import {
  fetchImportedPlaytime,
  importPlaytime,
  removeImportedPlaytime,
  type TimeUnit,
} from '../../api/sheets'
import { PickSheet } from './PickSheet'
import { useSheet } from './useSheet'

const UNITS: TimeUnit[] = ['hours', 'minutes', 'seconds']
const games = (count: number) => `${count} ${count === 1 ? 'game' : 'games'}`
const hours = (seconds: number) => {
  const value = Math.round((seconds / 3600) * 10) / 10
  return `${value} ${value === 1 ? 'hour' : 'hours'}`
}

/** Hours played elsewhere, from a file another tracker or launcher saved. */
export function PlaytimeImport({ onChanged }: { onChanged: () => unknown }) {
  const sheet = useSheet<Awaited<ReturnType<typeof importPlaytime>>, TimeUnit | null>(
    importPlaytime,
    null,
  )
  const kept = useResource(['playtime', 'imported'], fetchImportedPlaytime)
  const [done, setDone] = useState('')
  const { seen } = sheet

  async function apply() {
    const answer = await sheet.apply()
    if (!answer) return
    setDone(`Read ${hours(answer.seconds)} in ${games(answer.total)}.`)
    void kept.reload()
    onChanged()
  }

  async function remove() {
    try {
      const { removed } = await removeImportedPlaytime()
      setDone(`Took the imported hours out of ${games(removed)}.`)
      void kept.reload()
      onChanged()
    } catch {
      setDone('The imported hours could not be taken out. Try again.')
    }
  }

  return (
    <section className="od-sheet" aria-labelledby="od-playtime-import">
      <div className="od-playtime__section-head">
        <h2 id="od-playtime-import">Hours from elsewhere</h2>
      </div>
      <p>
        Pick a CSV file that a launcher or another tracker saved, with a column for the name and one
        for the time played. The hours count in each game’s total, not in the calendar. A newer file
        replaces the hours of an older one.
      </p>
      <div className="od-thing-actions">
        <PickSheet
          label="Choose a CSV file"
          busy={sheet.busy}
          onPick={(file) => {
            setDone('')
            return sheet.pick(file)
          }}
        />
        {kept.data?.games ? (
          <Button type="button" disabled={sheet.busy} onClick={() => void remove()}>
            Take out {hours(kept.data.seconds)} from files
          </Button>
        ) : null}
      </div>
      <div aria-live="polite">
        {sheet.error ? <p role="alert">{sheet.error}</p> : null}
        {done ? <p>{done}</p> : null}
        {seen ? (
          <>
            {seen.needs_unit || sheet.extra ? (
              <p className="od-thing-actions">
                <span>The times in {sheet.fileName} are in</span>
                {UNITS.map((unit) => (
                  <Button
                    key={unit}
                    type="button"
                    size="sm"
                    aria-pressed={sheet.extra === unit}
                    disabled={sheet.busy}
                    onClick={() => void sheet.change(unit)}
                  >
                    {unit}
                  </Button>
                ))}
              </p>
            ) : null}
            {seen.needs_unit ? null : (
              <>
                <p>
                  {hours(seen.seconds)} in {games(seen.total)} of the library.{' '}
                  {seen.skipping
                    ? `${seen.skipping} ${seen.skipping === 1 ? 'row' : 'rows'} left out.`
                    : ''}
                </p>
                <ul className="od-sheet__rows">
                  {seen.games.map((game) => (
                    <li key={game.game_uuid}>
                      {game.title}, {game.system}: {hours(game.seconds)}
                      {game.before && game.before !== game.seconds
                        ? ` (was ${hours(game.before)})`
                        : ''}
                    </li>
                  ))}
                  {seen.skipped.map((row) => (
                    <li key={`skip-${row.row}`}>
                      {row.title}: left out. {row.why}.
                    </li>
                  ))}
                </ul>
                <div className="od-thing-actions">
                  <Button
                    type="button"
                    variant="primary"
                    disabled={sheet.busy || !seen.total}
                    onClick={() => void apply()}
                  >
                    Read in {games(seen.total)}
                  </Button>
                  <Button type="button" disabled={sheet.busy} onClick={sheet.cancel}>
                    Cancel
                  </Button>
                </div>
              </>
            )}
          </>
        ) : null}
      </div>
    </section>
  )
}
