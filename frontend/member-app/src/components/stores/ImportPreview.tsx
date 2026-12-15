import type { ImportPreview as Preview, ImportPreviewRow } from '../../api/ownership'

const ACTION_LABEL: Record<ImportPreviewRow['action'], string> = {
  link: 'Will link',
  relink: 'Will link now',
  review: 'To review',
  keep: 'Unchanged',
  skip: 'Skipped',
  over_limit: 'Over the limit',
}

const ORDER: ImportPreviewRow['action'][] = [
  'link',
  'relink',
  'review',
  'keep',
  'skip',
  'over_limit',
]

/** What an ownership import would do, before it runs: counts, then each row's reason. */
export function ImportPreview({ preview }: { preview: Preview }) {
  const counts = ORDER.filter((action) => preview.counts[action]).map(
    (action) => `${preview.counts[action]} ${ACTION_LABEL[action].toLowerCase()}`,
  )
  return (
    <div className="od-store-card__preview" aria-label="Import preview">
      <p>{counts.length ? counts.join(' · ') : 'Nothing to import.'}</p>
      {preview.will_fail ? (
        <p className="od-store-card__preview-warning">
          Your ownership register is full, so this import would stop. Clear titles you no longer
          need first.
        </p>
      ) : null}
      {preview.rows.length ? (
        <table className="od-store-card__preview-table" aria-label="Rows in this import">
          <thead>
            <tr>
              <th scope="col">Title</th>
              <th scope="col">Result</th>
              <th scope="col">Why</th>
            </tr>
          </thead>
          <tbody>
            {preview.rows.map((row, index) => (
              <tr key={`${row.external_app_id}-${index}`} data-action={row.action}>
                <td>{row.name || row.external_app_id}</td>
                <td>{ACTION_LABEL[row.action]}</td>
                <td>
                  {row.reason}
                  {row.game_name ? ` (${row.game_name})` : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {preview.truncated ? <p>Showing the first {preview.rows.length} rows.</p> : null}
    </div>
  )
}
