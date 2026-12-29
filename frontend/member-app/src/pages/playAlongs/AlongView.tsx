import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, confirmAction, useResource } from '@oneirodex/ui'
import {
  fetchAlong,
  leaveAlong,
  reachPart,
  removeAlong,
  removeComment,
  writeComment,
  type AlongDetail,
} from '../../api/evenings'
import { EmptyNote } from '../../components/EmptyNote'
import { PageStatus } from '../../components/PageStatus'
import { formatLocaleDate } from '../../utils/formatLocaleDate'
import { formatRelativeTime } from '../../utils/formatRelativeTime'
import { useAction } from '../household/useAction'
import { AlongForm } from './AlongForm'

type Run = ReturnType<typeof useAction>['run']

/** Part 0 is before the first one: hopes and guesses, nothing to spoil. */
const partName = (along: AlongDetail, part: number) =>
  part === 0 ? 'Before you start' : along.parts[part - 1]

function WriteForm({ along, busy, run }: { along: AlongDetail; busy: boolean; run: Run }) {
  const [text, setText] = useState('')
  const [chosen, setChosen] = useState<number | null>(null)
  const part = chosen ?? along.reached

  async function send(event: FormEvent) {
    event.preventDefault()
    if (await run(() => writeComment(along.id, part, text.trim()))) setText('')
  }

  return (
    <form className="od-thing-form" onSubmit={(event) => void send(event)}>
      <label className="od-thing-form__wide">
        Write something
        <textarea
          rows={3}
          maxLength={4000}
          required
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <label>
        Gives away as far as
        <select value={part} onChange={(event) => setChosen(Number(event.target.value))}>
          {['Nothing', ...along.parts].map((name, index) => (
            <option key={index} value={index}>
              {index ? `${index}. ${name}` : name}
            </option>
          ))}
        </select>
      </label>
      <div className="od-thing-form__wide od-thing-actions">
        <Button type="submit" variant="primary" disabled={busy || !text.trim()}>
          Send
        </Button>
        <span className="od-household__quiet">
          Only people who have finished that part can read it.
        </span>
      </div>
    </form>
  )
}

function Talk({ along, busy, run }: { along: AlongDetail; busy: boolean; run: Run }) {
  const parts = [0, ...along.parts.map((_, index) => index + 1)].filter(
    (part) =>
      along.comments.some((row) => row.part === part) ||
      along.waiting.some((row) => row.part === part),
  )
  if (!parts.length) return <EmptyNote>Nobody has written anything yet.</EmptyNote>
  return parts.map((part) => {
    const said = along.comments.filter((row) => row.part === part)
    const waiting = along.waiting.find((row) => row.part === part)?.count ?? 0
    return (
      <section key={part} className="od-along__part" aria-label={partName(along, part)}>
        <h4>{partName(along, part)}</h4>
        {said.length ? (
          <ul>
            {said.map((row) => (
              <li key={row.id}>
                <span className="od-household__quiet">
                  {row.name}, {formatRelativeTime(row.created_at)}
                </span>
                <p>{row.text}</p>
                {row.can_remove ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    aria-label={`Remove what ${row.name} wrote`}
                    onClick={() => void run(() => removeComment(along.id, row.id))}
                  >
                    Remove
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        {waiting ? (
          <p className="od-along__waiting">
            {waiting === 1 ? '1 comment waits' : `${waiting} comments wait`} until you have finished
            this part.
          </p>
        ) : null}
      </section>
    )
  })
}

/** One play-along: how far everybody is, and what they said about the parts you know. */
export function AlongView({ id }: { id: string }) {
  const navigate = useNavigate()
  const {
    data: along,
    loading,
    error,
    reload,
  } = useResource(['play-along', id], ({ signal }) => fetchAlong(id, { signal }), {
    refetchInterval: 30000,
  })
  const { busy, failure, run } = useAction(reload)
  const [editing, setEditing] = useState(false)
  if (!along)
    return (
      <PageStatus
        loading={loading}
        error={error}
        errorMessage="Unable to load this play-along."
        onRetry={reload}
      />
    )

  async function remove() {
    const sure = await confirmAction({
      title: `Remove ${along!.title}?`,
      body: ['Everything people wrote in it goes too.'],
      confirmLabel: 'Remove',
      tone: 'danger',
    })
    if (sure && (await run(() => removeAlong(along!.id))))
      navigate('/play-alongs', { replace: true })
  }

  return (
    <article className="od-household__card">
      <Link to="/play-alongs">All play-alongs</Link>
      <h2 className="od-household__heading">{along.title}</h2>
      <p>
        <Link to={`/game_details/${along.game.uuid}`}>{along.game.name}</Link>
        <span className="od-household__quiet">
          {[
            along.host ? `Host: ${along.host}` : null,
            along.ends_on ? `Finish by ${formatLocaleDate(along.ends_on)}` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </p>
      <PageStatus inline error={failure} />
      <div className="od-thing-actions">
        {along.joined ? (
          <>
            <label>
              I have finished{' '}
              <select
                value={along.reached}
                disabled={busy}
                onChange={(event) =>
                  void run(() => reachPart(along.id, Number(event.target.value)))
                }
              >
                {['Nothing yet', ...along.parts].map((name, index) => (
                  <option key={index} value={index}>
                    {index ? `${index}. ${name}` : name}
                  </option>
                ))}
              </select>
            </label>
            <Button
              type="button"
              disabled={busy}
              onClick={() => void run(() => leaveAlong(along.id))}
            >
              Leave
            </Button>
          </>
        ) : (
          <Button
            type="button"
            variant="primary"
            disabled={busy}
            onClick={() => void run(() => reachPart(along.id, 0))}
          >
            Join in
          </Button>
        )}
        {along.hosting ? (
          <>
            <Button type="button" onClick={() => setEditing(!editing)}>
              Edit
            </Button>
            <Button type="button" disabled={busy} onClick={() => void remove()}>
              Remove
            </Button>
          </>
        ) : null}
      </div>
      {editing ? (
        <AlongForm
          along={along}
          onCancel={() => setEditing(false)}
          onMade={() => {
            setEditing(false)
            void reload()
          }}
        />
      ) : null}
      <h3 className="od-household__heading">How far everyone is</h3>
      {along.members.length ? (
        <ul className="od-along__people">
          {along.members.map((person) => (
            <li key={person.id}>
              <span>{person.name}</span>
              <progress
                aria-label={`${person.name}: ${person.reached} of ${along.parts.length} parts`}
                max={along.parts.length}
                value={person.reached}
              />
              <span className="od-household__quiet">
                {person.reached >= along.parts.length
                  ? 'Finished'
                  : `${person.reached} of ${along.parts.length}`}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyNote>Nobody is playing along right now.</EmptyNote>
      )}
      <h3 className="od-household__heading">What people say</h3>
      <Talk along={along} busy={busy} run={run} />
      {along.joined ? <WriteForm along={along} busy={busy} run={run} /> : null}
    </article>
  )
}
