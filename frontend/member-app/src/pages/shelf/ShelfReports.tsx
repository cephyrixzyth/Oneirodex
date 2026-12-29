import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@oneirodex/ui'
import { shelfCsvHref, type InsuranceRow, type Shelf, type ShelfCopy } from '../../api/shelf'
import { EmptyNote } from '../../components/EmptyNote'
import { CopyList } from '../../components/copies/CopyList'
import { ValueLine } from '../../components/copies/ValueLine'
import { ShelfImport } from '../../components/sheets/ShelfImport'
import { COMPLETENESS, CONDITIONS, money } from '../../components/thingLabels'
import { ShelfCards } from './ShelfCards'

type Report = 'everything' | 'duplicates' | 'missing' | 'insurance'

const REPORTS: Record<Report, { label: string; title: string; empty: string }> = {
  everything: {
    label: 'Everything',
    title: 'Everything on the shelf',
    empty: 'No copies yet. Scan a box, add one below, or open a game and add one under My copies.',
  },
  duplicates: {
    label: 'Doubles',
    title: 'Games owned more than once',
    empty: 'No doubles. A game counts when you have two physical copies for the same system.',
  },
  missing: {
    label: 'Missing parts',
    title: 'Copies with something missing',
    empty: 'Nothing is missing. Copies without their box or manual are listed here.',
  },
  insurance: {
    label: 'Insurance',
    title: 'Insurance list',
    empty: 'Nothing to insure yet. Physical copies and hardware are listed here.',
  },
}

interface Column<T> {
  label: string
  value: (row: T) => ReactNode
}

const name = (copy: ShelfCopy) =>
  copy.game_uuid ? (
    <Link to={`/game_details/${encodeURIComponent(copy.game_uuid)}#copies`}>{copy.game_name}</Link>
  ) : (
    copy.game_name
  )

const COPY_COLUMNS: Column<ShelfCopy>[] = [
  { label: 'Game', value: name },
  { label: 'System', value: (copy) => copy.system },
  {
    label: 'Copy',
    value: (copy) =>
      [copy.kind === 'digital' ? 'Digital' : 'Physical', copy.edition, copy.region]
        .filter(Boolean)
        .join(', '),
  },
  { label: 'In the box', value: (copy) => COMPLETENESS[copy.completeness || ''] },
  { label: 'Condition', value: (copy) => CONDITIONS[copy.condition || ''] },
  { label: 'Paid', value: (copy) => money(copy.price_paid, copy.currency) },
  { label: 'Worth today', value: (copy) => money(copy.value_now, copy.currency) },
  { label: 'Where', value: (copy) => (copy.lent_to ? `Lent to ${copy.lent_to}` : copy.location) },
]

const MISSING_COLUMNS: Column<ShelfCopy>[] = [
  { label: 'Game', value: name },
  { label: 'System', value: (copy) => copy.system },
  { label: 'Missing', value: (copy) => copy.missing },
  { label: 'Edition', value: (copy) => copy.edition },
  { label: 'Region', value: (copy) => copy.region },
  { label: 'Where', value: (copy) => copy.location },
]

const INSURANCE_COLUMNS: Column<InsuranceRow>[] = [
  { label: 'Item', value: (row) => row.name },
  { label: 'System', value: (row) => row.system },
  { label: 'Serial number', value: (row) => row.serial },
  { label: 'Condition', value: (row) => CONDITIONS[row.condition || ''] },
  { label: 'Acquired', value: (row) => row.acquired_on },
  { label: 'Where', value: (row) => row.location },
  { label: 'Receipts', value: (row) => row.receipts || null },
  {
    label: 'Worth',
    value: (row) =>
      row.worth ? (
        <>
          {money(row.worth, row.currency)}
          {row.worth_is === 'price' ? (
            <span className="od-myshelf__quiet"> (price paid)</span>
          ) : null}
        </>
      ) : null,
  },
]

function Table<T>({ label, columns, rows }: { label: string; columns: Column<T>[]; rows: T[] }) {
  return (
    <div className="od-myshelf__scroll">
      <table className="od-myshelf__table" aria-label={label}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.label} scope="col">
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {columns.map((column) => (
                <td key={column.label}>{column.value(row) || '—'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** The copies as four lists, each to save as a spreadsheet or print. */
export function ShelfReports({ shelf, reload }: { shelf: Shelf; reload: () => unknown }) {
  const [cards, setCards] = useState(false)
  const [codes, setCodes] = useState(true)
  const [report, setReport] = useState<Report>('everything')
  const { title, empty } = REPORTS[report]
  const { rows, totals, unvalued } = shelf.insurance
  const counts: Record<Report, number> = {
    everything: shelf.copies.length,
    duplicates: shelf.duplicates.length,
    missing: shelf.missing.length,
    insurance: rows.length,
  }

  return (
    <section className="od-myshelf-report">
      <div className="od-myshelf__bar">
        <div
          className="od-myshelf__chips od-filter-chip-group--compact"
          role="group"
          aria-label="List"
        >
          {(Object.keys(REPORTS) as Report[]).map((id) => (
            <button
              key={id}
              type="button"
              className="od-filter-chip"
              aria-pressed={report === id}
              onClick={() => setReport(id)}
            >
              {REPORTS[id].label} {counts[id]}
            </button>
          ))}
        </div>
        {counts[report] ? (
          <div className="od-thing-actions">
            <a className="od-cbtn" href={shelfCsvHref(report)} download>
              Download spreadsheet
            </a>
            {report === 'insurance' ? null : (
              <Button type="button" aria-pressed={cards} onClick={() => setCards(!cards)}>
                {cards ? 'Show as a list' : 'Show as cards'}
              </Button>
            )}
            {cards && report !== 'insurance' ? (
              <Button type="button" aria-pressed={codes} onClick={() => setCodes(!codes)}>
                {codes ? 'Leave out the codes' : 'Add codes to scan'}
              </Button>
            ) : null}
            <Button type="button" onClick={() => window.print()}>
              Print or save as PDF
            </Button>
          </div>
        ) : null}
      </div>
      <h2 className="od-myshelf__print-title">
        {title}, {new Date().toLocaleDateString()}
      </h2>
      {counts[report] === 0 ? <EmptyNote>{empty}</EmptyNote> : null}
      {counts[report] > 0 && report === 'insurance' ? (
        <>
          <Table label={title} columns={INSURANCE_COLUMNS} rows={rows} />
          <p className="od-myshelf__total">
            {totals.length ? (
              <strong>
                Total {totals.map((total) => money(total.amount, total.currency)).join(' + ')}
              </strong>
            ) : null}{' '}
            {unvalued
              ? `${unvalued} ${unvalued === 1 ? 'item has' : 'items have'} no price or value recorded.`
              : ''}
          </p>
        </>
      ) : null}
      {counts[report] > 0 && report !== 'insurance' && cards ? (
        <ShelfCards copies={report === 'everything' ? shelf.copies : shelf[report]} codes={codes} />
      ) : null}
      {counts[report] > 0 && report !== 'insurance' && !cards ? (
        <Table
          label={title}
          columns={report === 'missing' ? MISSING_COLUMNS : COPY_COLUMNS}
          rows={
            { everything: shelf.copies, duplicates: shelf.duplicates, missing: shelf.missing }[
              report
            ]
          }
        />
      ) : null}
      {report === 'everything' ? (
        <div className="od-myshelf__screen">
          {shelf.worth_over_time.some((line) => line.points.length > 1) ? (
            <>
              <h2 className="od-myshelf__heading">Worth over time</h2>
              {shelf.worth_over_time.map((line) => (
                <ValueLine key={line.currency} points={line.points} currency={line.currency} />
              ))}
            </>
          ) : null}
          <h2 className="od-myshelf__heading">Games that are not in the library</h2>
          <CopyList
            copies={shelf.copies.filter((copy) => !copy.game_uuid)}
            onChange={() => void reload()}
            nameOf={(copy) => copy.game_name || copy.title || ''}
            empty="Own a game the library does not have? Add it here."
          />
          <ShelfImport onAdded={reload} />
        </div>
      ) : null}
    </section>
  )
}
