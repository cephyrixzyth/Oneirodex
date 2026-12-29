import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, useResource, useShellConfig } from '@oneirodex/ui'
import { addGoal, fetchGoals, removeGoal, type Goal } from '../api/playing'
import { yearReviewCardUrl } from '../api/yearReview'
import { ContextBar } from '../chrome/ContextBar'
import { EmptyNote } from '../components/EmptyNote'
import { PageStatus } from '../components/PageStatus'
import { SaveCardButton } from '../components/SaveCardButton'
import { RepeatingTasks } from '../components/tracking/RepeatingTasks'
import '../components/ThingFields.css'
import { formatLocaleDate } from '../utils/formatLocaleDate'
import { GoalForm } from './goals/GoalForm'
import { useAction } from './household/useAction'
import './HouseholdPages.css'
import './GoalsPage.css'

const UNITS = {
  hours: ['hour played', 'hours played'],
  games: ['game played', 'different games played'],
  finish: ['game finished', 'games finished'],
}

export function goalTitle(goal: Goal): string {
  if (goal.kind === 'game') return `Finish ${goal.game?.name ?? 'a game you can no longer open'}`
  const [one, many] = UNITS[goal.kind]
  return `${goal.target} ${goal.target === 1 ? one : many} every ${goal.period}`
}

export function goalState(goal: Goal): string {
  if (goal.kind === 'game' && !goal.ends_on) return goal.reached ? 'Finished' : 'Not finished yet'
  const count = goal.kind === 'game' ? '' : `${goal.progress} of ${goal.target}, `
  if (goal.reached) return `${count}done`
  if (goal.late) return `Was due ${formatLocaleDate(goal.ends_on, { fallback: null })}`
  const days = goal.days_left ?? 0
  return `${count}${days ? `${days} ${days === 1 ? 'day' : 'days'} left` : 'last day'}`
}

function GoalRow({ goal, busy, onRemove }: { goal: Goal; busy: boolean; onRemove: () => void }) {
  const title = goalTitle(goal)
  return (
    <li className="od-thing-row" data-reached={goal.reached || undefined}>
      <span className="od-goals__goal">
        {goal.game?.name ? <Link to={`/game_details/${goal.game.uuid}`}>{title}</Link> : title}
        {goal.kind === 'game' ? null : (
          <progress
            className="od-goals__bar"
            aria-label={title}
            max={goal.target}
            value={Math.min(goal.progress, goal.target)}
          />
        )}
        <span className="od-household__quiet">{goalState(goal)}</span>
      </span>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={busy}
        aria-label={`Remove goal: ${title}`}
        onClick={onRemove}
      >
        Remove
      </Button>
    </li>
  )
}

/** This month and the eleven before it, newest first. */
function lastMonths(today = new Date()) {
  return Array.from({ length: 12 }, (_, back) => {
    const day = new Date(today.getFullYear(), today.getMonth() - back, 1)
    return {
      id: `${day.getFullYear()}-${day.getMonth() + 1}`,
      year: day.getFullYear(),
      month: day.getMonth() + 1,
      label: day.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
    }
  })
}

function MonthPicture() {
  const [months] = useState(() => lastMonths())
  const [chosen, setChosen] = useState(months[0])
  const url = yearReviewCardUrl(chosen.year, chosen.month)
  return (
    <section className="od-household__card" aria-labelledby="od-goals-picture">
      <h2 id="od-goals-picture" className="od-household__heading">
        Your month as a picture
      </h2>
      <div className="od-thing-actions od-field-row">
        <select
          aria-label="Month"
          value={chosen.id}
          onChange={(event) =>
            setChosen(months.find((month) => month.id === event.target.value) ?? months[0])
          }
        >
          {months.map((month) => (
            <option key={month.id} value={month.id}>
              {month.label}
            </option>
          ))}
        </select>
        <SaveCardButton url={url} name={`oneirodex-${chosen.id}`} />
        <Link to="/year-review">The whole year</Link>
      </div>
      <img className="od-goals__picture" src={url} alt={`Your play in ${chosen.label}`} />
    </section>
  )
}

/** Goals a member sets themselves, counted from their play, and a picture of each month. */
export function GoalsPage() {
  const useNewChrome = Boolean(useShellConfig().enableNewChrome)
  const { data, loading, error, reload } = useResource(['goals'], fetchGoals)
  const { busy, failure, run } = useAction(reload)
  const [adding, setAdding] = useState(false)
  const goals = data?.goals ?? []
  const reached = goals.filter((goal) => goal.reached).length
  return (
    <>
      {useNewChrome ? (
        <ContextBar summary={goals.length ? `${reached} of ${goals.length} reached` : null} />
      ) : null}
      <div className="od-more-page od-household">
        {useNewChrome ? null : (
          <div className="od-page-header">
            <h1>Goals</h1>
          </div>
        )}
        <section className="od-household__card" aria-labelledby="od-goals-mine">
          <h2 id="od-goals-mine" className="od-household__heading">
            My goals
          </h2>
          <p className="od-household__quiet">
            Only you see these. They fill in by themselves as you play and mark games as beaten or
            completed, and weekly, monthly and yearly goals start again each time.
          </p>
          <PageStatus
            inline
            loading={loading}
            error={error}
            errorMessage="Unable to load your goals."
            onRetry={reload}
          />
          <PageStatus inline error={failure} />
          {data && !goals.length ? <EmptyNote>No goals yet.</EmptyNote> : null}
          {goals.length ? (
            <ul className="od-thing-list od-goals__list">
              {goals.map((goal) => (
                <GoalRow
                  key={goal.id}
                  goal={goal}
                  busy={busy}
                  onRemove={() => void run(() => removeGoal(goal.id))}
                />
              ))}
            </ul>
          ) : null}
          {adding ? (
            <GoalForm
              busy={busy}
              onAdd={(goal) => run(() => addGoal(goal))}
              onClose={() => setAdding(false)}
            />
          ) : data ? (
            <Button type="button" onClick={() => setAdding(true)}>
              Add a goal
            </Button>
          ) : null}
        </section>
        <RepeatingTasks />
        <MonthPicture />
      </div>
    </>
  )
}
