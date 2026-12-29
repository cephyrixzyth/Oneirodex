import { useState } from 'react'
import { Button } from '@oneirodex/ui'
import { importShelf, type SheetRow } from '../../api/sheets'
import { PickSheet } from './PickSheet'
import { useSheet } from './useSheet'

const copies = (count: number) => `${count} ${count === 1 ? 'copy' : 'copies'}`

function line(row: SheetRow) {
  const name = [row.title || `Row ${row.row}`, row.system].filter(Boolean).join(', ')
  if (row.why) return `${name}: left out. ${row.why}.`
  const notes = [row.game_uuid ? 'in the library' : 'not in the library']
  if (row.unread?.length) notes.push(`could not read ${row.unread.join(', ')}`)
  return `${name}: ${notes.join('; ')}`
}

/** A collection kept in a spreadsheet, put on the shelf in one go. */
export function ShelfImport({ onAdded }: { onAdded: () => unknown }) {
  const sheet = useSheet((csv, apply) => importShelf(csv, apply), null)
  const [done, setDone] = useState('')
  const { seen } = sheet

  async function apply() {
    const answer = await sheet.apply()
    if (!answer) return
    setDone(`Added ${copies(answer.adding)}.`)
    onAdded()
  }

  return (
    <section className="od-sheet od-myshelf__screen" aria-labelledby="od-shelf-import">
      <h2 id="od-shelf-import" className="od-myshelf__heading">
        Bring in a spreadsheet
      </h2>
      <p className="od-myshelf__quiet">
        Pick a CSV file from Excel, Google Sheets or a collection app. It needs a column called
        Title or Name. System, condition, price, value, date and place are read when they are there.
        You see what will be added before anything is saved.
      </p>
      <PickSheet
        label="Choose a CSV file"
        busy={sheet.busy}
        onPick={(file) => {
          setDone('')
          return sheet.pick(file)
        }}
      />
      <div aria-live="polite">
        {sheet.error ? <p role="alert">{sheet.error}</p> : null}
        {done ? <p>{done}</p> : null}
        {seen ? (
          <>
            <p>
              {sheet.fileName}: {copies(seen.adding)} to add, {seen.in_library} matched to the
              library. {seen.skipping ? `${seen.skipping} left out. ` : ''}
              {seen.ignored.length ? `Columns not used: ${seen.ignored.join(', ')}.` : ''}
            </p>
            <ul className="od-sheet__rows">
              {seen.rows.map((row) => (
                <li key={row.row}>{line(row)}</li>
              ))}
            </ul>
            {seen.total > seen.rows.length ? (
              <p className="od-myshelf__quiet">The first {seen.rows.length} rows are shown.</p>
            ) : null}
            <div className="od-thing-actions">
              <Button
                type="button"
                variant="primary"
                disabled={sheet.busy || !seen.adding}
                onClick={() => void apply()}
              >
                Add {copies(seen.adding)}
              </Button>
              <Button type="button" disabled={sheet.busy} onClick={sheet.cancel}>
                Cancel
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </section>
  )
}
