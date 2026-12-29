import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, useResource, useViewer } from '@oneirodex/ui'
import { fetchRound, swipeGame, type TogetherGame, type TogetherRound } from '../../api/household'
import { PageStatus } from '../../components/PageStatus'
import { useAction } from './useAction'

/** How far a card has to be dragged, in pixels, before letting go counts. */
const FAR_ENOUGH = 90

function Card({
  game,
  busy,
  onAnswer,
}: {
  game: TogetherGame
  busy: boolean
  onAnswer: (liked: boolean) => void
}) {
  const from = useRef<number | null>(null)
  const [moved, setMoved] = useState(0)

  useEffect(() => {
    function key(event: KeyboardEvent) {
      const typing = event.target instanceof HTMLElement && event.target.closest('input, select')
      if (busy || typing || event.repeat) return
      if (event.key === 'ArrowLeft') onAnswer(false)
      else if (event.key === 'ArrowRight') onAnswer(true)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })

  function letGo() {
    from.current = null
    if (Math.abs(moved) >= FAR_ENOUGH && !busy) onAnswer(moved > 0)
    setMoved(0)
  }

  return (
    <div className="od-together">
      <div
        className="od-together__card"
        data-leaning={moved > 40 ? 'yes' : moved < -40 ? 'no' : undefined}
        style={moved ? { transform: `translateX(${moved}px) rotate(${moved / 30}deg)` } : undefined}
        onPointerDown={(event) => {
          from.current = event.clientX
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (from.current !== null) setMoved(event.clientX - from.current)
        }}
        onPointerUp={letGo}
        onPointerCancel={() => {
          from.current = null
          setMoved(0)
        }}
      >
        {game.cover_url ? <img src={game.cover_url} alt="" draggable={false} /> : null}
        <div className="od-together__about">
          <h2>{game.name}</h2>
          <p className="od-household__quiet">
            {[game.why, game.hours ? `about ${Math.round(game.hours) || 1} h of story` : null]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {game.summary ? <p>{game.summary}</p> : null}
        </div>
      </div>
      <div className="od-together__answers">
        <Button type="button" disabled={busy} onClick={() => onAnswer(false)}>
          No
        </Button>
        <Button type="button" variant="primary" disabled={busy} onClick={() => onAnswer(true)}>
          Yes
        </Button>
      </div>
    </div>
  )
}

function Result({ round, title, uuids }: { round: TogetherRound; title: string; uuids: string[] }) {
  const navigate = useNavigate()
  const { isChild } = useViewer()
  const games = round.games.filter((game) => uuids.includes(game.uuid))
  return (
    <section className="od-household__card" role="status">
      <h2 className="od-household__heading">{title}</h2>
      <ul className="od-household__covers">
        {games.map((game) => (
          <li key={game.uuid}>
            <Link to={`/game_details/${game.uuid}`}>
              {game.cover_url ? <img src={game.cover_url} alt="" /> : null}
              {game.name}
            </Link>
          </li>
        ))}
      </ul>
      {isChild ? null : (
        <Button
          type="button"
          onClick={() =>
            navigate('/game-nights', {
              state: {
                games: uuids,
                people: round.members.filter((member) => !member.me).map((member) => member.id),
              },
            })
          }
        >
          Plan a game night with {games.length === 1 ? 'it' : 'these'}
        </Button>
      )}
    </section>
  )
}

export function TogetherDeck({ id }: { id: string }) {
  const {
    data: round,
    loading,
    error,
    reload,
  } = useResource(['together', id], ({ signal }) => fetchRound(id, { signal }), {
    refetchInterval: 4000,
  })
  const { busy, failure, run } = useAction(reload)
  const [who, setWho] = useState<number | null>(null)
  if (!round)
    return (
      <PageStatus
        loading={loading}
        error={error}
        errorMessage="Unable to load this round."
        onRetry={reload}
      />
    )
  const me = round.members.find((member) => member.me)
  const answering = round.members.find((member) => member.id === who) ?? me
  const next = answering && round.games.find((game) => !answering.swiped.includes(game.uuid))
  const waiting = round.members.filter((member) => member.swiped.length < round.games.length)

  return (
    <>
      <Link to="/together">Start again</Link>
      {round.agreed.length ? (
        <Result round={round} title="You all said yes" uuids={round.agreed} />
      ) : null}
      {round.finished && !round.agreed.length && round.closest.length ? (
        <Result
          round={round}
          title="Nobody agreed on one game. These came closest"
          uuids={round.closest}
        />
      ) : null}
      {round.finished && !round.closest.length && !round.agreed.length ? (
        <p role="status">Everyone said no to everything. Start again for other games.</p>
      ) : null}
      {round.started_by_me && !round.finished ? (
        <label className="od-household__check">
          Answering for
          <select
            value={answering?.id}
            onChange={(event) => setWho(Number(event.target.value))}
            aria-label="Answering for"
          >
            {round.members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.me ? 'Myself' : member.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <PageStatus inline error={failure} />
      {next && answering ? (
        <Card
          key={`${answering.id}-${next.uuid}`}
          game={next}
          busy={busy}
          onAnswer={(liked) => void run(() => swipeGame(round.id, next.uuid, liked, answering.id))}
        />
      ) : null}
      {!next && !round.finished ? (
        <p role="status">
          Done. Waiting for {waiting.map((member) => (member.me ? 'you' : member.name)).join(', ')}.
        </p>
      ) : null}
      <ul className="od-household__progress" aria-label="How far everyone is">
        {round.members.map((member) => (
          <li key={member.id}>
            {member.name}: {member.swiped.length} of {round.games.length}
          </li>
        ))}
      </ul>
    </>
  )
}
