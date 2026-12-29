import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, confirmAction, useResource } from '@oneirodex/ui'
import {
  answerNight,
  cancelNight,
  chooseNightGame,
  fetchNight,
  removeNightGame,
  suggestGame,
  voteForGame,
  type GameNight,
  type NightAnswer,
  type NightGame,
} from '../../api/household'
import { EmptyNote } from '../../components/EmptyNote'
import { PageStatus } from '../../components/PageStatus'
import { NightForm } from './NightForm'
import { NightNeeds } from '../../components/tracking/NightNeeds'
import { SuggestGame } from './SuggestGame'
import { nightTime } from './nightTime'
import { useAction } from './useAction'

const ANSWERS: [NightAnswer, string][] = [
  ['yes', 'I’m coming'],
  ['maybe', 'Maybe'],
  ['no', 'I can’t'],
]

const GROUPS: [NightAnswer | null, string][] = [
  ['yes', 'Coming'],
  ['maybe', 'Maybe'],
  ['no', 'Not coming'],
  [null, 'No answer yet'],
]

type Run = (work: () => Promise<unknown>) => Promise<boolean>

function Guests({ night }: { night: GameNight }) {
  return (
    <dl className="od-household__guests">
      {GROUPS.map(([answer, label]) => {
        const names = night.guests.filter((guest) => guest.answer === answer)
        return names.length ? (
          <div key={label}>
            <dt>
              {label} ({names.length})
            </dt>
            <dd>{names.map((guest) => guest.name).join(', ')}</dd>
          </div>
        ) : null
      })}
    </dl>
  )
}

function GameRow({
  night,
  game,
  open,
  busy,
  run,
}: {
  night: GameNight
  game: NightGame
  open: boolean
  busy: boolean
  run: Run
}) {
  return (
    <li className="od-thing-row" data-chosen={game.chosen || undefined}>
      <div className="od-household__game">
        {game.cover_url ? <img src={game.cover_url} alt="" loading="lazy" /> : null}
        <div>
          <Link to={`/game_details/${game.uuid}`}>
            <strong>{game.name}</strong>
          </Link>
          {game.chosen ? <span className="od-household__badge">We’re playing this</span> : null}
          <span className="od-household__quiet">
            {game.votes.length
              ? `${game.votes.length} ${game.votes.length === 1 ? 'vote' : 'votes'}: ${game.votes.join(', ')}`
              : 'No votes yet'}
          </span>
        </div>
      </div>
      {open ? (
        <div className="od-thing-actions">
          <Button
            type="button"
            aria-pressed={game.voted}
            variant={game.voted ? 'primary' : undefined}
            disabled={busy}
            onClick={() => void run(() => voteForGame(night.id, game.uuid, !game.voted))}
          >
            {game.voted ? 'Voted' : 'Vote'}
          </Button>
          {night.hosting ? (
            <Button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(() => chooseNightGame(night.id, game.chosen ? null : game.uuid))
              }
            >
              {game.chosen ? 'Undo choice' : 'Choose'}
            </Button>
          ) : null}
          {night.hosting || game.mine ? (
            <Button
              type="button"
              aria-label={`Take ${game.name} off the list`}
              disabled={busy}
              onClick={() => void run(() => removeNightGame(night.id, game.uuid))}
            >
              Remove
            </Button>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}

export function NightDetail({ id }: { id: string }) {
  const {
    data: night,
    loading,
    error,
    reload,
  } = useResource(['game-night', id], ({ signal }) => fetchNight(id, { signal }), {
    refetchInterval: 20000,
  })
  const { busy, failure, run } = useAction(reload)
  const [editing, setEditing] = useState(false)
  if (!night)
    return (
      <PageStatus
        loading={loading}
        error={error}
        errorMessage="Unable to load this game night."
        onRetry={reload}
      />
    )
  const open = !night.cancelled && !night.past

  async function cancel() {
    const sure = await confirmAction({
      title: 'Cancel this game night?',
      body: ['Everyone who is coming gets a notice.'],
      confirmLabel: 'Cancel the night',
      tone: 'danger',
    })
    if (sure) await run(() => cancelNight(night!.id))
  }

  return (
    <article className="od-household__card">
      <Link to="/game-nights">All game nights</Link>
      <h2 className="od-household__heading">{night.title}</h2>
      {night.cancelled ? <p className="od-household__badge">Cancelled</p> : null}
      <p>
        <time dateTime={night.starts_at}>{nightTime(night.starts_at)}</time>
        {night.location ? `, ${night.location}` : ''}
        {night.host ? <span className="od-household__quiet">Host: {night.host}</span> : null}
      </p>
      {night.notes ? <p className="od-household__notes">{night.notes}</p> : null}
      <PageStatus inline error={failure} />
      {open ? (
        <div className="od-thing-actions">
          <div className="od-cbtn-group" role="group" aria-label="Your answer">
            {ANSWERS.map(([answer, label]) => (
              <button
                key={answer}
                type="button"
                className={`od-cbtn${night.my_answer === answer ? ' is-on' : ''}`}
                aria-pressed={night.my_answer === answer}
                disabled={busy}
                onClick={() => void run(() => answerNight(night.id, answer))}
              >
                {label}
              </button>
            ))}
          </div>
          {night.hosting ? (
            <>
              <Button type="button" onClick={() => setEditing(!editing)}>
                Edit
              </Button>
              <Button type="button" disabled={busy} onClick={() => void cancel()}>
                Cancel the night
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
      {editing ? (
        <NightForm
          night={night}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            void reload()
          }}
        />
      ) : null}
      <h3 className="od-household__heading">Who’s coming</h3>
      <Guests night={night} />
      <h3 className="od-household__heading">What to play</h3>
      {night.games.length ? (
        <ul className="od-thing-list">
          {night.games.map((game) => (
            <GameRow key={game.uuid} night={night} game={game} open={open} busy={busy} run={run} />
          ))}
        </ul>
      ) : (
        <EmptyNote>No games suggested yet.</EmptyNote>
      )}
      {night.hidden_games ? (
        <p className="od-household__quiet">
          {night.hidden_games === 1
            ? 'One more game is on the list that your account cannot open.'
            : `${night.hidden_games} more games are on the list that your account cannot open.`}
        </p>
      ) : null}
      {open ? (
        <SuggestGame
          listed={night.games.map((game) => game.uuid)}
          busy={busy}
          onPick={(uuid) => void run(() => suggestGame(night.id, uuid))}
        />
      ) : null}
      {night.cancelled ? null : (
        <NightNeeds nightId={night.id} open={open} hosting={night.hosting} />
      )}
    </article>
  )
}
