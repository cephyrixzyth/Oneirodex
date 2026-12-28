import { useState, type FormEvent } from 'react'
import { Button } from '@oneirodex/ui'
import {
  answerTimeRequest,
  deviceTimezone,
  giveTime,
  saveLimits,
  type FamilyChild,
  type WeekSummary,
} from '../../api/household'
import { PageStatus } from '../../components/PageStatus'
import { showToast } from '../../utils/toast'
import { hoursText, playTimeText } from './playTimeText'
import { useAction } from './useAction'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

function Week({ week, label }: { week: WeekSummary; label: string }) {
  const most = Math.max(...week.days, 1)
  return (
    <figure className="od-household__week">
      <figcaption>
        {label}: {hoursText(week.total_seconds)}
      </figcaption>
      <ol>
        {week.days.map((seconds, day) => (
          <li key={DAYS[day]} title={`${DAYS[day]}: ${hoursText(seconds)}`}>
            <span aria-hidden="true" style={{ height: `${(seconds / most) * 100}%` }} />
            <small>
              {DAYS[day]}
              <span className="od-household__sr"> {hoursText(seconds)}</span>
            </small>
          </li>
        ))}
      </ol>
      {week.games.length ? (
        <p className="od-household__quiet">
          {week.games.map((game) => `${game.name} (${hoursText(game.seconds)})`).join(', ')}
        </p>
      ) : null}
    </figure>
  )
}

const minutesOf = (text: string) => (text.trim() === '' ? null : Number(text))

function LimitForm({ child, onSaved }: { child: FamilyChild; onSaved: () => unknown }) {
  const text = (value: number | null | undefined) => (value == null ? '' : String(value))
  const [draft, setDraft] = useState({
    weekday: text(child.limits?.weekday_minutes),
    weekend: text(child.limits?.weekend_minutes),
    start: child.limits?.bedtime_start ?? '',
    end: child.limits?.bedtime_end ?? '',
  })
  const { busy, failure, run } = useAction(onSaved)
  const field = (
    key: keyof typeof draft,
    label: string,
    type: 'number' | 'time',
    placeholder?: string,
  ) => (
    <label>
      {label}
      <input
        type={type}
        {...(type === 'number' ? { min: 0, max: 1440, step: 1 } : {})}
        placeholder={placeholder}
        value={draft[key]}
        onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
      />
    </label>
  )

  async function save(event: FormEvent) {
    event.preventDefault()
    const saved = await run(() =>
      saveLimits(child.id, {
        weekday_minutes: minutesOf(draft.weekday),
        weekend_minutes: minutesOf(draft.weekend),
        bedtime_start: draft.start || null,
        bedtime_end: draft.end || null,
        timezone: deviceTimezone(),
      }),
    )
    if (saved) showToast(`Saved for ${child.name}`, 'success')
  }

  return (
    <form className="od-thing-form" onSubmit={(event) => void save(event)}>
      {field('weekday', 'Minutes on Monday to Friday', 'number', 'No limit')}
      {field('weekend', 'Minutes on Saturday and Sunday', 'number', 'No limit')}
      {field('start', 'Bedtime', 'time')}
      {field('end', 'May play again at', 'time')}
      <div className="od-thing-form__wide od-thing-actions">
        <PageStatus inline error={failure} />
        <Button type="submit" variant="primary" disabled={busy}>
          Save limits
        </Button>
        <span className="od-household__quiet">
          Leave a field empty for no limit. Times are in {deviceTimezone().replaceAll('_', ' ')}.
        </span>
      </div>
    </form>
  )
}

/** One child: what they asked, today, two weeks of play, and the limits. */
export function ChildLimits({ child, reload }: { child: FamilyChild; reload: () => unknown }) {
  const { busy, failure, run } = useAction(reload)
  const { request, today } = child
  return (
    <section className="od-household__card" aria-label={child.name}>
      <h2 className="od-household__heading">{child.name}</h2>
      <p>
        {today ? playTimeText(today) : 'No limits set.'}{' '}
        <span className="od-household__quiet">Played today: {hoursText(child.played_today)}</span>
      </p>
      <PageStatus inline error={failure} />
      {request ? (
        <div className="od-thing-row" role="group" aria-label={`${child.name} asks for more time`}>
          <span>
            Asks for {request.minutes} more minutes{request.note ? `: “${request.note}”` : '.'}
          </span>
          <span className="od-thing-actions">
            <Button
              type="button"
              variant="primary"
              disabled={busy}
              onClick={() => void run(() => answerTimeRequest(request.id, true))}
            >
              Give {request.minutes} minutes
            </Button>
            <Button
              type="button"
              disabled={busy}
              onClick={() => void run(() => answerTimeRequest(request.id, false))}
            >
              Not now
            </Button>
          </span>
        </div>
      ) : null}
      {today && !request ? (
        <div className="od-thing-actions">
          {[15, 30, 60].map((minutes) => (
            <Button
              key={minutes}
              type="button"
              size="sm"
              disabled={busy}
              onClick={() => void run(() => giveTime(child.id, minutes))}
            >
              Give {minutes} minutes
            </Button>
          ))}
        </div>
      ) : null}
      <div className="od-household__weeks">
        <Week week={child.this_week} label="This week" />
        <Week week={child.last_week} label="Last week" />
      </div>
      <LimitForm child={child} onSaved={reload} />
    </section>
  )
}
