import { useResource } from '@oneirodex/ui'
import { fetchPeople, type Person } from '../../api/household'
import { EmptyNote } from '../../components/EmptyNote'
import { PageStatus } from '../../components/PageStatus'

/** Tick the people who are playing. `already` are guests who stay listed whatever happens. */
export function PeoplePicker({
  legend,
  value,
  onChange,
  already = [],
}: {
  legend: string
  value: number[]
  onChange: (ids: number[]) => void
  already?: Person[]
}) {
  const { data, loading, error, reload } = useResource(['household-people'], fetchPeople)
  const people = data
    ? [...data, ...already.filter((guest) => !data.some((person) => person.id === guest.id))]
    : []
  return (
    <fieldset className="od-household__people od-thing-form__wide">
      <legend>{legend}</legend>
      <PageStatus inline loading={loading} error={error} onRetry={reload} />
      {data && !people.length ? (
        <EmptyNote>There is nobody else with an account here yet.</EmptyNote>
      ) : null}
      <div className="od-household__ticks">
        {people.map((person) => (
          <label key={person.id}>
            <input
              type="checkbox"
              checked={value.includes(person.id)}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...value, person.id]
                    : value.filter((id) => id !== person.id),
                )
              }
            />
            {person.name}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
