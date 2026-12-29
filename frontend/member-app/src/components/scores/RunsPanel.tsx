import { useState, type FormEvent } from 'react'
import { Button, confirmAction, useResource } from '@oneirodex/ui'
import {
  changeRun,
  fetchRuns,
  removeRun,
  startRun,
  type ChallengeRun,
  type RunMember,
} from '../../api/evenings'
import { useAction } from '../../pages/household/useAction'
import { formatLocaleDate } from '../../utils/formatLocaleDate'
import { PageStatus } from '../PageStatus'

type Run = ReturnType<typeof useAction>['run']

/** Starting points: every line can be changed before the run begins. */
const IDEAS: [string, string[]][] = [
  ['No deaths', ['Dying ends the run']],
  [
    'Lost for good',
    ['A character that falls is gone', 'Only the first one met in each place may join'],
  ],
  ['One weapon', ['Only the first weapon found']],
  ['Lowest level', ['No optional fights', 'No levelling up on purpose']],
  ['Nothing bought', ['No shops']],
]

const STATES = { running: 'Under way', won: 'Done', lost: 'Lost' }
const MEMBER_STATES: [RunMember['state'], string][] = [
  ['in', 'With you'],
  ['kept', 'Resting'],
  ['lost', 'Lost'],
]

function StartForm({
  busy,
  onStart,
  onClose,
}: {
  busy: boolean
  onStart: (title: string, rules: string[]) => Promise<boolean>
  onClose: () => void
}) {
  const [title, setTitle] = useState('')
  const [rules, setRules] = useState('')

  async function start(event: FormEvent) {
    event.preventDefault()
    if (
      await onStart(
        title,
        rules.split('\n').filter((line) => line.trim()),
      )
    )
      onClose()
  }

  return (
    <form className="od-thing-form" onSubmit={(event) => void start(event)}>
      <div className="od-thing-form__wide od-thing-actions" role="group" aria-label="Ideas">
        {IDEAS.map(([name, lines]) => (
          <Button
            key={name}
            type="button"
            size="sm"
            onClick={() => {
              setTitle(name)
              setRules(lines.join('\n'))
            }}
          >
            {name}
          </Button>
        ))}
      </div>
      <label>
        Name
        <input
          type="text"
          required
          maxLength={120}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label className="od-thing-form__wide">
        Rules
        <textarea
          rows={3}
          placeholder="One on each line"
          value={rules}
          onChange={(event) => setRules(event.target.value)}
        />
      </label>
      <div className="od-thing-form__wide od-thing-actions">
        <Button type="submit" variant="primary" disabled={busy || !title.trim()}>
          Start the run
        </Button>
        <Button type="button" onClick={onClose}>
          Close
        </Button>
      </div>
    </form>
  )
}

function Members({ run, busy, act }: { run: ChallengeRun; busy: boolean; act: Run }) {
  const [name, setName] = useState('')
  const [place, setPlace] = useState('')
  const save = (members: RunMember[]) => act(() => changeRun(run.id, { members }))

  async function add(event: FormEvent) {
    event.preventDefault()
    if (await save([...run.members, { name: name.trim(), place: place.trim(), state: 'in' }])) {
      setName('')
      setPlace('')
    }
  }

  return (
    <>
      {run.members.length ? (
        <ul className="od-thing-list" aria-label="Characters">
          {run.members.map((member, index) => (
            <li
              key={index}
              className="od-thing-row"
              data-lost={member.state === 'lost' || undefined}
            >
              <span>
                {member.name}
                {member.place ? (
                  <span className="od-household__quiet">Found at {member.place}</span>
                ) : null}
              </span>
              {run.mine ? (
                <span className="od-thing-actions">
                  <select
                    aria-label={`How ${member.name} is`}
                    value={member.state}
                    disabled={busy}
                    onChange={(event) =>
                      void save(
                        run.members.map((row, at) =>
                          at === index
                            ? { ...row, state: event.target.value as RunMember['state'] }
                            : row,
                        ),
                      )
                    }
                  >
                    {MEMBER_STATES.map(([id, label]) => (
                      <option key={id} value={id}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    aria-label={`Remove ${member.name}`}
                    onClick={() => void save(run.members.filter((_, at) => at !== index))}
                  >
                    Remove
                  </Button>
                </span>
              ) : (
                <span className="od-household__quiet">
                  {MEMBER_STATES.find(([id]) => id === member.state)?.[1]}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {run.mine ? (
        <form className="od-thing-actions od-field-row" onSubmit={(event) => void add(event)}>
          <input
            type="text"
            required
            maxLength={60}
            aria-label="Character"
            placeholder="Character"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <input
            type="text"
            maxLength={80}
            aria-label="Where you found them"
            placeholder="Found at"
            value={place}
            onChange={(event) => setPlace(event.target.value)}
          />
          <Button type="submit" size="sm" disabled={busy || !name.trim()}>
            Add
          </Button>
        </form>
      ) : null}
    </>
  )
}

function RunCard({ run, busy, act }: { run: ChallengeRun; busy: boolean; act: Run }) {
  const change = (changes: Parameters<typeof changeRun>[1]) =>
    void act(() => changeRun(run.id, changes))

  async function remove() {
    const sure = await confirmAction({
      title: `Remove ${run.title}?`,
      confirmLabel: 'Remove',
      tone: 'danger',
    })
    if (sure) await act(() => removeRun(run.id))
  }

  return (
    <details className="od-run" open={run.mine && run.state === 'running'}>
      <summary>
        <strong>{run.title}</strong>{' '}
        <span className="od-household__badge">{STATES[run.state]}</span>
        <span className="od-household__quiet">
          {[
            run.mine ? null : run.name,
            `since ${formatLocaleDate(run.started_at)}`,
            run.deaths ? `${run.deaths} ${run.deaths === 1 ? 'death' : 'deaths'}` : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </summary>
      {run.rules.length ? (
        <ul className="od-run__rules" aria-label="Rules">
          {run.rules.map((rule, index) => (
            <li key={index}>{rule}</li>
          ))}
        </ul>
      ) : null}
      <Members run={run} busy={busy} act={act} />
      {run.mine ? (
        <div className="od-thing-actions">
          <span className="od-run__deaths" role="group" aria-label="Deaths">
            Deaths: {run.deaths}
            <Button
              type="button"
              size="sm"
              aria-label="One death less"
              disabled={busy || !run.deaths}
              onClick={() => change({ deaths: run.deaths - 1 })}
            >
              −
            </Button>
            <Button
              type="button"
              size="sm"
              aria-label="One death more"
              disabled={busy}
              onClick={() => change({ deaths: run.deaths + 1 })}
            >
              +
            </Button>
          </span>
          {run.state === 'running' ? (
            <>
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => change({ state: 'won' })}
              >
                I did it
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => change({ state: 'lost' })}
              >
                It is over
              </Button>
            </>
          ) : (
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => change({ state: 'running' })}
            >
              Go on with it
            </Button>
          )}
          <label className="od-household__check od-run__share">
            <input
              type="checkbox"
              checked={run.shared}
              disabled={busy}
              onChange={(event) => change({ shared: event.target.checked })}
            />
            Show it to the others here
          </label>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void remove()}
          >
            Remove
          </Button>
        </div>
      ) : null}
    </details>
  )
}

/** Game page: playthroughs with rules of their own. */
export function RunsPanel({ gameUuid }: { gameUuid: string }) {
  const { data, loading, error, reload } = useResource(['runs', gameUuid], ({ signal }) =>
    fetchRuns(gameUuid, { signal }),
  )
  const { busy, failure, run: act } = useAction(reload)
  const [starting, setStarting] = useState(false)
  return (
    <section aria-label="Challenge runs">
      <h3 className="od-household__heading">Challenge runs</h3>
      <PageStatus inline loading={loading} error={error} onRetry={reload} />
      <PageStatus inline error={failure} />
      {data?.length ? null : (
        <p className="od-household__quiet">
          Play it with rules of your own, such as no deaths or one weapon, and keep track here.
        </p>
      )}
      {data?.map((run) => (
        <RunCard key={run.id} run={run} busy={busy} act={act} />
      ))}
      {starting ? (
        <StartForm
          busy={busy}
          onStart={(title, rules) => act(() => startRun(gameUuid, { title, rules }))}
          onClose={() => setStarting(false)}
        />
      ) : data ? (
        <Button type="button" size="sm" onClick={() => setStarting(true)}>
          Start a run
        </Button>
      ) : null}
    </section>
  )
}
