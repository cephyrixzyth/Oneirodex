import { Button } from '@oneirodex/ui'
import { fetchFilterFields, type FilterNode } from '../../api/savedFilters'
import {
  emptyValue,
  FilterBuilder,
  useFilterFields,
} from '../../components/filterBuilder/FilterBuilder'

/** "Every game" or a filter, for a rule's form. */
export function GameFilter({
  tree,
  onChange,
}: {
  tree: FilterNode | null
  onChange: (tree: FilterNode | null) => void
}) {
  const { fields, failed } = useFilterFields(fetchFilterFields)
  if (failed) return <p className="od-household__quiet">Filters are unavailable right now.</p>
  if (!tree) {
    return (
      <div className="od-thing-actions">
        <span>For every game.</span>
        <Button
          type="button"
          size="sm"
          disabled={!fields.length}
          onClick={() =>
            onChange({
              op: 'and',
              nodes: [{ field: fields[0].field, value: emptyValue(fields[0]) }],
            })
          }
        >
          Only some games
        </Button>
      </div>
    )
  }
  return (
    <div className="od-fb-editor">
      <FilterBuilder value={tree} fields={fields} onChange={onChange} />
      <div>
        <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}>
          Every game
        </Button>
      </div>
    </div>
  )
}
