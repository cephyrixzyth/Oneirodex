import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, confirmAction, useResource } from '@oneirodex/ui'
import { fetchCup, removeCup, reportMatch, type CupDetail, type CupMatch } from '../../api/evenings'
import { PageStatus } from '../../components/PageStatus'
import { useAction } from '../household/useAction'
import { CUP_KINDS } from './CupForm'

type Report = (
  match: CupMatch,
  score: [number, number] | null,
  winner?: number | null,
) => Promise<boolean>

/** Fill in one result: two scores, and who won when they are level. */
function ResultForm({
  match,
  names,
  draws,
  busy,
  onReport,
  onClose,
}: {
  match: CupMatch
  names: [string, string]
  /** A league match may end level; in a knockout somebody goes through. */
  draws: boolean
  busy: boolean
  onReport: Report
  onClose: () => void
}) {
  const [left, setLeft] = useState(String(match.score?.[0] ?? ''))
  const [right, setRight] = useState(String(match.score?.[1] ?? ''))
  const [winner, setWinner] = useState(match.winner)
  const level = left !== '' && Number(left) === Number(right)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (await onReport(match, [Number(left), Number(right)], level && !draws ? winner : null))
      onClose()
  }

  return (
    <form className="od-cup__report" onSubmit={(event) => void save(event)}>
      {([left, right] as const).map((value, side) => (
        <label key={side}>
          {names[side]}
          <input
            type="number"
            min={0}
            max={999999}
            step={1}
            required
            autoFocus={side === 0}
            value={value}
            onChange={(event) => (side ? setRight : setLeft)(event.target.value)}
          />
        </label>
      ))}
      {level && !draws ? (
        <fieldset className="od-household__people">
          <legend>Level. Who went through?</legend>
          <div className="od-household__ticks">
            {names.map((name, side) => (
              <label key={side}>
                <input
                  type="radio"
                  name={`through-${match.id}`}
                  required
                  checked={winner === match.sides[side]}
                  onChange={() => setWinner(match.sides[side])}
                />
                {name}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <div className="od-thing-actions">
        <Button type="submit" size="sm" variant="primary" disabled={busy}>
          Save
        </Button>
        {match.score ? (
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => void onReport(match, null).then((done) => done && onClose())}
          >
            Take back
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
    </form>
  )
}

function Match({
  match,
  cup,
  busy,
  onReport,
}: {
  match: CupMatch
  cup: CupDetail
  busy: boolean
  onReport: Report
}) {
  const [open, setOpen] = useState(false)
  const names = match.sides.map((side) =>
    side === null ? 'To be decided' : cup.entrants[side],
  ) as [string, string]
  const ready = !match.sides.includes(null)
  return (
    <li className="od-cup__match" aria-label={`${names[0]} against ${names[1]}`}>
      {names.map((name, side) => (
        <div
          key={side}
          className="od-cup__side"
          data-won={(match.winner !== null && match.winner === match.sides[side]) || undefined}
          data-open={match.sides[side] === null || undefined}
        >
          <span>
            {name}
            {match.winner !== null && match.winner === match.sides[side] ? (
              <span className="visually-hidden"> (won)</span>
            ) : null}
          </span>
          <span>{match.score?.[side] ?? ''}</span>
        </div>
      ))}
      {open ? (
        <ResultForm
          match={match}
          names={names}
          draws={cup.kind === 'league'}
          busy={busy}
          onReport={onReport}
          onClose={() => setOpen(false)}
        />
      ) : cup.can_report && ready ? (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label={`${match.score ? 'Change' : 'Fill in'} the result of ${names[0]} against ${names[1]}`}
          onClick={() => setOpen(true)}
        >
          {match.score ? 'Change' : 'Fill in result'}
        </Button>
      ) : null}
    </li>
  )
}

function Standings({ cup }: { cup: CupDetail }) {
  return (
    <div className="od-cup__scroll">
      <table className="od-cup__table">
        <caption className="visually-hidden">Standings</caption>
        <thead>
          <tr>
            <th scope="col">Place</th>
            <th scope="col">Name</th>
            <th scope="col">Played</th>
            <th scope="col">Won</th>
            <th scope="col">Drawn</th>
            <th scope="col">Lost</th>
            <th scope="col">Score</th>
            <th scope="col">Points</th>
          </tr>
        </thead>
        <tbody>
          {cup.standings!.map((row, index) => (
            <tr key={row.entrant}>
              <td>{index + 1}</td>
              <th scope="row">{cup.entrants[row.entrant]}</th>
              <td>{row.played}</td>
              <td>{row.won}</td>
              <td>{row.drawn}</td>
              <td>{row.lost}</td>
              <td>
                {row.scored} : {row.against}
              </td>
              <td>{row.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** One tournament: its table or its bracket, and the results as they come in. */
export function CupView({ id }: { id: string }) {
  const navigate = useNavigate()
  const {
    data: cup,
    loading,
    error,
    reload,
  } = useResource(['tournament', id], ({ signal }) => fetchCup(id, { signal }), {
    refetchInterval: 20000,
  })
  const { busy, failure, run } = useAction(reload)
  if (!cup)
    return (
      <PageStatus
        loading={loading}
        error={error}
        errorMessage="Unable to load this tournament."
        onRetry={reload}
      />
    )
  const report: Report = (match, score, winner = null) =>
    run(() => reportMatch(cup.id, match.id, { score, winner }))

  async function remove() {
    const sure = await confirmAction({
      title: `Remove ${cup!.title}?`,
      body: ['Its results go too.'],
      confirmLabel: 'Remove',
      tone: 'danger',
    })
    if (sure && (await run(() => removeCup(cup!.id)))) navigate('/tournaments', { replace: true })
  }

  return (
    <article className="od-household__card">
      <Link to="/tournaments">All tournaments</Link>
      <h2 className="od-household__heading">{cup.title}</h2>
      <p>
        {CUP_KINDS[cup.kind].name}
        {cup.game ? (
          <>
            {' in '}
            <Link to={`/game_details/${cup.game.uuid}`}>{cup.game.name}</Link>
          </>
        ) : null}
        <span className="od-household__quiet">
          {[
            `${cup.played} of ${cup.matches_total} played`,
            cup.host ? `Host: ${cup.host}` : null,
            cup.can_report ? 'You can fill in results' : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </p>
      {cup.finished ? (
        <p className="od-cup__champion" role="status">
          {cup.champion ? `${cup.champion} won` : 'Finished level at the top'}
        </p>
      ) : null}
      <PageStatus inline error={failure} />
      {cup.standings ? <Standings cup={cup} /> : null}
      <div className="od-cup__scroll">
        <div className={`od-cup__stages${cup.standings ? ' od-cup__stages--league' : ''}`}>
          {cup.stages.map((stage) => (
            <section key={stage.name} aria-label={stage.name}>
              <h3>{stage.name}</h3>
              <ul>
                {stage.matches.map((match) => (
                  <Match key={match.id} match={match} cup={cup} busy={busy} onReport={report} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
      {cup.hosting ? (
        <div className="od-thing-actions">
          <Button type="button" disabled={busy} onClick={() => void remove()}>
            Remove this tournament
          </Button>
        </div>
      ) : null}
    </article>
  )
}
