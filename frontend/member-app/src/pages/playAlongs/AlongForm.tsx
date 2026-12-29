import { useState, type FormEvent } from 'react'
import { Button } from '@oneirodex/ui'
import { changeAlong, makeAlong, type AlongDetail } from '../../api/evenings'
import { PageStatus } from '../../components/PageStatus'
import { ChooseGame, type ChosenGame } from '../household/ChooseGame'
import { PeoplePicker } from '../household/PeoplePicker'

const lines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

/** Start one, or change its name, its last day and what the parts are called. */
export function AlongForm({
  along = null,
  onMade,
  onCancel,
}: {
  along?: AlongDetail | null
  onMade: (along: { id: number }) => void
  onCancel: () => void
}) {
  const [game, setGame] = useState<ChosenGame | null>(null)
  const [title, setTitle] = useState(along?.title ?? '')
  const [parts, setParts] = useState(along?.parts.join('\n') ?? '')
  const [endsOn, setEndsOn] = useState(along?.ends_on ?? '')
  const [asked, setAsked] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const count = lines(parts).length

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const fields = { title, parts: lines(parts), ends_on: endsOn || null }
    try {
      if (along) {
        await changeAlong(along.id, fields)
        onMade(along)
      } else {
        onMade(await makeAlong({ ...fields, game_uuid: game!.uuid, guest_ids: asked }))
      }
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  return (
    <form className="od-thing-form od-household__card" onSubmit={(event) => void save(event)}>
      {along ? null : <ChooseGame value={game} onChange={setGame} label="Which game" />}
      <label>
        Name
        <input
          type="text"
          maxLength={120}
          placeholder={game ? `${game.name} together` : 'Our play-along'}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label>
        Finish by (optional)
        <input type="date" value={endsOn} onChange={(event) => setEndsOn(event.target.value)} />
      </label>
      <label className="od-thing-form__wide">
        Parts of the game
        <textarea
          rows={6}
          required
          placeholder={'One on each line, in order:\nThe first temple\nThe city\nThe ending'}
          value={parts}
          onChange={(event) => setParts(event.target.value)}
        />
        <span className="od-household__quiet">
          {along
            ? 'You can rename parts and add more at the end. Everyone’s place and comments stay with the part’s number.'
            : 'Name them so that they give nothing away: everybody sees these.'}
        </span>
      </label>
      {along ? null : <PeoplePicker legend="Who to ask along" value={asked} onChange={setAsked} />}
      <div className="od-thing-form__wide od-thing-actions">
        <PageStatus inline error={error} />
        <Button type="submit" variant="primary" disabled={busy || !count || !(along || game)}>
          {along ? 'Save changes' : 'Start'}
        </Button>
        <Button type="button" onClick={onCancel}>
          Close
        </Button>
      </div>
    </form>
  )
}
