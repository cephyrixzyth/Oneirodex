import { useState, type FormEvent } from 'react'
import { Button, confirmAction, useResource } from '@oneirodex/ui'
import {
  deleteCleanupRule,
  fetchCleanupRules,
  previewCleanup,
  saveCleanupRule,
  type CleanupDraft,
  type CleanupRule,
} from '../../api/libraryCare'
import { PageStatus } from '../../components/PageStatus'
import { useAction } from '../household/useAction'
import { dayText, sizeText } from './careText'
import { GameFilter } from './GameFilter'

const NEW: CleanupDraft = {
  name: '',
  tree: null,
  unplayed_months: 24,
  min_size_gb: 10,
  grace_days: 30,
  enabled: true,
}

function RuleForm({ rule, onDone }: { rule: CleanupRule | null; onDone: () => unknown }) {
  const [draft, setDraft] = useState<CleanupDraft>(rule ?? NEW)
  const [found, setFound] = useState<{ count: number; size: number } | null>(null)
  const { busy, failure, run } = useAction(() => undefined)
  const change = (part: Partial<CleanupDraft>) => {
    setDraft({ ...draft, ...part })
    setFound(null)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (await run(() => saveCleanupRule(draft, rule?.id))) onDone()
  }

  return (
    <form className="od-thing-form" onSubmit={(event) => void save(event)}>
      <label>
        Name
        <input
          required
          maxLength={80}
          value={draft.name}
          onChange={(event) => change({ name: event.target.value })}
        />
      </label>
      <label>
        Months without anyone playing
        <input
          type="number"
          required
          min={1}
          max={120}
          value={draft.unplayed_months || ''}
          onChange={(event) => change({ unplayed_months: Number(event.target.value) })}
        />
      </label>
      <label>
        At least this many GB
        <input
          type="number"
          min={1}
          max={10000}
          placeholder="Any size"
          value={draft.min_size_gb ?? ''}
          onChange={(event) =>
            change({ min_size_gb: event.target.value ? Number(event.target.value) : null })
          }
        />
      </label>
      <label>
        Days to object
        <input
          type="number"
          required
          min={7}
          max={180}
          value={draft.grace_days || ''}
          onChange={(event) => change({ grace_days: Number(event.target.value) })}
        />
      </label>
      <div className="od-thing-form__wide">
        <GameFilter tree={draft.tree} onChange={(tree) => change({ tree })} />
      </div>
      <label className="od-household__check od-thing-form__wide">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(event) => change({ enabled: event.target.checked })}
        />
        Check every day
      </label>
      <div className="od-thing-form__wide od-thing-actions">
        <PageStatus inline error={failure} />
        <Button type="submit" variant="primary" disabled={busy}>
          Save rule
        </Button>
        <Button
          type="button"
          disabled={busy || !draft.name.trim()}
          onClick={() => void run(async () => setFound(await previewCleanup(draft)))}
        >
          What would it list?
        </Button>
        <Button type="button" variant="ghost" onClick={() => onDone()}>
          Cancel
        </Button>
        <span role="status">
          {found
            ? `${found.count} ${found.count === 1 ? 'game' : 'games'}, ${sizeText(found.size)}. At most 25 are listed at a time, largest first.`
            : ''}
        </span>
      </div>
    </form>
  )
}

/** For admins: which games are suggested for deletion. */
export function CleanupRules() {
  const { data, loading, error, reload } = useResource(
    ['library-care', 'cleanup'],
    fetchCleanupRules,
  )
  const { busy, failure, run } = useAction(reload)
  const [editing, setEditing] = useState<CleanupRule | 'new' | null>(null)
  const done = () => {
    setEditing(null)
    return reload()
  }

  async function remove(rule: CleanupRule) {
    const sure = await confirmAction({
      title: `Delete the rule “${rule.name}”?`,
      body: 'The games it listed are no longer leaving. No game is deleted.',
      confirmLabel: 'Delete rule',
    })
    if (sure) await run(() => deleteCleanupRule(rule.id))
  }

  return (
    <section className="od-household__card" aria-labelledby="od-care-cleanup">
      <h2 id="od-care-cleanup" className="od-household__heading">
        Clean-up rules
      </h2>
      <p className="od-household__quiet">
        A rule lists games under Leaving soon and tells everyone. Favorites, games somebody has
        started and games somebody keeps are never listed. When the time is up you get a notice, and
        you delete each game yourself.
      </p>
      <PageStatus inline loading={loading} error={error} errorMessage="Unable to load the rules." />
      <PageStatus inline error={failure} />
      <ul className="od-thing-list">
        {data?.map((rule) => (
          <li key={rule.id} className="od-thing-row">
            <span>
              {rule.name}
              <span className="od-household__quiet">
                Not played for {rule.unplayed_months} months
                {rule.min_size_gb ? `, ${rule.min_size_gb} GB or more` : ''}, {rule.grace_days} days
                to object.{' '}
                {!rule.enabled
                  ? 'Off.'
                  : rule.checked_at
                    ? `Checked ${dayText(rule.checked_at)}.`
                    : 'First check in a few minutes.'}
              </span>
            </span>
            <span className="od-thing-actions">
              <Button
                type="button"
                size="sm"
                aria-label={`Edit ${rule.name}`}
                onClick={() => setEditing(rule)}
              >
                Edit
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-label={`Delete rule ${rule.name}`}
                onClick={() => void remove(rule)}
              >
                Delete
              </Button>
            </span>
          </li>
        ))}
      </ul>
      {editing ? (
        <RuleForm
          key={editing === 'new' ? 'new' : editing.id}
          rule={editing === 'new' ? null : editing}
          onDone={done}
        />
      ) : (
        <Button type="button" onClick={() => setEditing('new')}>
          Add a clean-up rule
        </Button>
      )}
    </section>
  )
}
