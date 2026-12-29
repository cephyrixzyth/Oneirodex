import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button, useResource } from '@oneirodex/ui'
import { addTask, fetchTasks, removeTask, tickTask, type RepeatingTask } from '../../api/tracking'
import { SuggestGame } from '../../pages/household/SuggestGame'
import { useAction } from '../../pages/household/useAction'
import { EmptyNote } from '../EmptyNote'
import { PageStatus } from '../PageStatus'
import '../ThingFields.css'

/** Monday first; 5 January 2026 is a Monday. */
export const dayName = (weekday: number) =>
  new Date(2026, 0, 5 + weekday).toLocaleDateString(undefined, { weekday: 'long' })

export function taskState(task: RepeatingTask): string {
  const unit = task.weekday === null ? 'day' : 'week'
  return [
    task.weekday === null ? 'Every day' : `Every week from ${dayName(task.weekday)}`,
    task.streak > 1 ? `${task.streak} ${unit}s in a row` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

function TaskForm({
  busy,
  onAdd,
  onClose,
}: {
  busy: boolean
  onAdd: (task: Parameters<typeof addTask>[0]) => Promise<boolean>
  onClose: () => void
}) {
  const [title, setTitle] = useState('')
  const [weekday, setWeekday] = useState('')
  const [game, setGame] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const added = await onAdd({
      title,
      weekday: weekday === '' ? null : Number(weekday),
      game_uuid: game,
    })
    if (added) onClose()
  }

  return (
    <>
      <form className="od-thing-form" onSubmit={(event) => void submit(event)}>
        <label>
          What to do
          <input
            type="text"
            required
            maxLength={120}
            placeholder="Collect the daily reward"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label>
          Starts again
          <select value={weekday} onChange={(event) => setWeekday(event.target.value)}>
            <option value="">Every day</option>
            {[0, 1, 2, 3, 4, 5, 6].map((day) => (
              <option key={day} value={day}>
                Every {dayName(day)}
              </option>
            ))}
          </select>
        </label>
        <div className="od-thing-form__wide od-thing-actions">
          <Button type="submit" variant="primary" disabled={busy}>
            Add the task
          </Button>
          <Button type="button" onClick={onClose}>
            Close
          </Button>
          {game ? <span role="status">Goes with the game you chose.</span> : null}
        </div>
      </form>
      <SuggestGame
        label="Which game is it for (if you like)"
        listed={game ? [game] : []}
        busy={busy}
        onPick={setGame}
      />
    </>
  )
}

/** Things to do again each day or week, such as a daily reward, with how long they were kept up. */
export function RepeatingTasks() {
  const { data, loading, error, reload } = useResource(['repeating-tasks'], fetchTasks)
  const { busy, failure, run } = useAction(reload)
  const [adding, setAdding] = useState(false)
  return (
    <section className="od-household__card" aria-labelledby="od-goals-tasks">
      <h2 id="od-goals-tasks" className="od-household__heading">
        Again and again
      </h2>
      <p className="od-household__quiet">
        Daily rewards, weekly quests and the like. A tick goes away when the next day or week
        begins, and you see how many you kept up in a row. Only you see these.
      </p>
      <PageStatus inline loading={loading} error={error} onRetry={reload} />
      <PageStatus inline error={failure} />
      {data && !data.length && !adding ? <EmptyNote>No tasks yet.</EmptyNote> : null}
      {data?.length ? (
        <ul className="od-thing-list">
          {data.map((task) => (
            <li key={task.id} className="od-thing-row">
              <span>
                <label className="od-household__check">
                  <input
                    type="checkbox"
                    checked={task.done}
                    disabled={busy}
                    onChange={(event) => void run(() => tickTask(task.id, event.target.checked))}
                  />
                  {task.title}
                </label>
                <span className="od-household__quiet">
                  {task.game ? (
                    <>
                      <Link to={`/game_details/${task.game.uuid}`}>{task.game.name}</Link>
                      {' · '}
                    </>
                  ) : null}
                  {taskState(task)}
                </span>
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-label={`Remove task: ${task.title}`}
                onClick={() => void run(() => removeTask(task.id))}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {adding ? (
        <TaskForm
          busy={busy}
          onAdd={(task) => run(() => addTask(task))}
          onClose={() => setAdding(false)}
        />
      ) : data ? (
        <Button type="button" onClick={() => setAdding(true)}>
          Add a task
        </Button>
      ) : null}
    </section>
  )
}
