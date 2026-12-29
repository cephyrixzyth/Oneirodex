import { useState } from 'react'
import { Button } from '@oneirodex/ui'
import { importBoardGames } from '../../api/tracking'
import { PickSheet } from '../../components/sheets/PickSheet'
import { useSheet } from '../../components/sheets/useSheet'

const games = (count: number) => `${count} ${count === 1 ? 'game' : 'games'}`

/** A collection kept somewhere else, looked at first and then taken in. */
export function BoardGameImport({ onAdded }: { onAdded: () => unknown }) {
  const sheet = useSheet((csv, apply) => importBoardGames(csv, apply), null)
  const [done, setDone] = useState('')
  const { seen } = sheet

  async function apply() {
    const answer = await sheet.apply()
    if (!answer) return
    setDone(`Added ${games(answer.new)}.`)
    onAdded()
  }

  return (
    <section className="od-household__card" aria-labelledby="od-board-import">
      <h2 id="od-board-import" className="od-household__heading">
        Bring in a list
      </h2>
      <p className="od-household__quiet">
        Pick a CSV file with a column called Name. The collection file you can export from
        BoardGameGeek works as it is, with players, minutes and number of plays. You see what will
        be added before anything is saved.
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
              {games(seen.new)} to add{seen.known ? `, ${seen.known} you already have` : ''}.
            </p>
            <p className="od-household__quiet">{seen.games.join(' · ')}</p>
            <div className="od-thing-actions">
              <Button
                type="button"
                variant="primary"
                disabled={sheet.busy || !seen.new}
                onClick={() => void apply()}
              >
                Add {games(seen.new)}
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
