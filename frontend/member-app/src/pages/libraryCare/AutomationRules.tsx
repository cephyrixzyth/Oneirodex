import { useState, type FormEvent } from 'react'
import { Button, confirmAction, useResource } from '@oneirodex/ui'
import {
  deleteAutomationRule,
  fetchAutomation,
  saveAutomationRule,
  type Automation,
  type AutomationDraft,
  type AutomationRule,
} from '../../api/libraryCare'
import { PageStatus } from '../../components/PageStatus'
import { useAction } from '../household/useAction'
import { GameFilter } from './GameFilter'

function RuleForm({
  rule,
  options,
  onDone,
}: {
  rule: AutomationRule | null
  options: Automation
  onDone: () => unknown
}) {
  const [draft, setDraft] = useState<AutomationDraft>(
    rule ?? {
      name: '',
      trigger: options.triggers[0].id,
      tree: null,
      action: options.actions[0].id,
      collection_id: null,
      enabled: true,
    },
  )
  const { busy, failure, run } = useAction(() => undefined)
  const change = (part: Partial<AutomationDraft>) => setDraft({ ...draft, ...part })
  const needsCollection = options.actions.find((row) => row.id === draft.action)?.collection

  async function save(event: FormEvent) {
    event.preventDefault()
    if (await run(() => saveAutomationRule(draft, rule?.id))) onDone()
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
        When
        <select value={draft.trigger} onChange={(event) => change({ trigger: event.target.value })}>
          {options.triggers.map((row) => (
            <option key={row.id} value={row.id}>
              {row.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Do this
        <select value={draft.action} onChange={(event) => change({ action: event.target.value })}>
          {options.actions.map((row) => (
            <option key={row.id} value={row.id}>
              {row.label}
            </option>
          ))}
        </select>
      </label>
      {needsCollection ? (
        <label>
          Collection
          <select
            required
            value={draft.collection_id ?? ''}
            onChange={(event) => change({ collection_id: Number(event.target.value) || null })}
          >
            <option value="">Choose one</option>
            {options.collections.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="od-thing-form__wide">
        <GameFilter tree={draft.tree} onChange={(tree) => change({ tree })} />
      </div>
      <label className="od-household__check od-thing-form__wide">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(event) => change({ enabled: event.target.checked })}
        />
        On
      </label>
      <div className="od-thing-form__wide od-thing-actions">
        <PageStatus inline error={failure} />
        <Button type="submit" variant="primary" disabled={busy}>
          Save rule
        </Button>
        <Button type="button" variant="ghost" onClick={() => onDone()}>
          Cancel
        </Button>
        <span className="od-household__quiet">
          Counts from the moment you save it. Games already in the library are left alone.
        </span>
      </div>
    </form>
  )
}

/** For admins: "when this happens to a game, do that". */
export function AutomationRules() {
  const { data, loading, error, reload } = useResource(
    ['library-care', 'automation'],
    fetchAutomation,
  )
  const { busy, failure, run } = useAction(reload)
  const [editing, setEditing] = useState<AutomationRule | 'new' | null>(null)
  const done = () => {
    setEditing(null)
    return reload()
  }
  const label = (rows: { id: string; label: string }[] | undefined, id: string) =>
    rows?.find((row) => row.id === id)?.label ?? id

  async function remove(rule: AutomationRule) {
    const sure = await confirmAction({
      title: `Delete the rule “${rule.name}”?`,
      body: 'What it already did stays as it is.',
      confirmLabel: 'Delete rule',
    })
    if (sure) await run(() => deleteAutomationRule(rule.id))
  }

  return (
    <section className="od-household__card" aria-labelledby="od-care-automation">
      <h2 id="od-care-automation" className="od-household__heading">
        When this, then that
      </h2>
      <p className="od-household__quiet">
        Small jobs done for you every few minutes, once for each game.
      </p>
      <PageStatus inline loading={loading} error={error} errorMessage="Unable to load the rules." />
      <PageStatus inline error={failure} />
      <ul className="od-thing-list">
        {data?.rules.map((rule) => (
          <li key={rule.id} className="od-thing-row">
            <span>
              {rule.name}
              <span className="od-household__quiet">
                {label(data.triggers, rule.trigger)}: {label(data.actions, rule.action)}.{' '}
                {rule.enabled ? `Done for ${rule.done} so far.` : 'Off.'}
              </span>
              {rule.problem ? <PageStatus inline error={rule.problem} /> : null}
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
      {editing && data ? (
        <RuleForm
          key={editing === 'new' ? 'new' : editing.id}
          rule={editing === 'new' ? null : editing}
          options={data}
          onDone={done}
        />
      ) : (
        <Button type="button" disabled={!data} onClick={() => setEditing('new')}>
          Add a rule
        </Button>
      )}
    </section>
  )
}
