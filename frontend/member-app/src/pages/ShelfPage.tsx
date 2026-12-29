import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useResource, useShellConfig, useViewer } from '@oneirodex/ui'
import { fetchShelf, type Shelf } from '../api/shelf'
import { ContextBar } from '../chrome/ContextBar'
import { usesNewChrome } from '../chrome/usesNewChrome'
import { money } from '../components/thingLabels'
import { PageStatus } from '../components/PageStatus'
import { ShelfHardware } from './shelf/ShelfHardware'
import { ShelfKeys } from './shelf/ShelfKeys'
import { ShelfReports } from './shelf/ShelfReports'
import { ShelfScan } from './shelf/ShelfScan'
import { SeriesDetail, SeriesList } from './shelf/ShelfSeries'
import { ShelfSwaps } from './shelf/ShelfSwaps'
import './ShelfPage.css'

const VIEWS = [
  { id: 'games', label: 'Copies' },
  { id: 'scan', label: 'Scan boxes' },
  { id: 'hardware', label: 'Hardware' },
  { id: 'series', label: 'Series' },
  { id: 'swaps', label: 'Swap list' },
  { id: 'keys', label: 'Spare keys' },
]

/** Children do not trade. */
const GROWN_UP = ['swaps', 'keys']

const LEDES: Record<string, string> = {
  games:
    'Every copy you recorded, here or on a game’s My copies tab, with lists of doubles, missing parts and what it is all worth. Only you can see it.',
  scan: 'Scan the barcode on a box to put it on your shelf, one box after another.',
  hardware:
    'Your consoles, controllers and other gear, with serial numbers and receipts. Only you can see it.',
  series: 'The series your games belong to, and which parts are not in the library.',
  swaps: 'Copies people here would swap. Others see the game, its condition and its photos.',
  keys: 'Game keys the household has to spare. Take one and it is yours; nobody else sees the key.',
}

function shelfSummary(shelf: Shelf | undefined) {
  if (!shelf) return null
  const worth = shelf.insurance.totals.map((total) => money(total.amount, total.currency))
  return [
    `${shelf.copies.length} ${shelf.copies.length === 1 ? 'copy' : 'copies'}`,
    shelf.hardware.length ? `${shelf.hardware.length} hardware` : null,
    worth.length ? worth.join(' + ') : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** What a member owns outside the library folder: copies, hardware, series, spare keys. */
export function ShelfPage() {
  const useNewChrome = usesNewChrome(useShellConfig())
  const { isChild } = useViewer()
  const { seriesId } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const views = isChild ? VIEWS.filter((view) => !GROWN_UP.includes(view.id)) : VIEWS
  const asked = seriesId ? 'series' : searchParams.get('view') || 'games'
  const view = views.some((item) => item.id === asked) ? asked : 'games'
  const own = view === 'games' || view === 'hardware'
  const shelf = useResource(['shelf'], fetchShelf, { enabled: own })

  const selectView = (id: string) => navigate(id === 'games' ? '/shelf' : `/shelf?view=${id}`)

  return (
    <>
      {useNewChrome ? (
        <ContextBar
          views={views}
          activeView={view}
          onSelectView={selectView}
          summary={own ? shelfSummary(shelf.data) : null}
        />
      ) : null}
      <div className="od-more-page od-myshelf">
        {useNewChrome ? null : (
          <>
            <div className="od-page-header">
              <h1>Shelf</h1>
            </div>
            <div className="od-cbtn-group" role="group" aria-label="Shelf views">
              {views.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`od-cbtn${view === item.id ? ' is-on' : ''}`}
                  aria-pressed={view === item.id}
                  onClick={() => selectView(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </>
        )}
        {seriesId ? null : <p className="od-more-page__lede">{LEDES[view]}</p>}
        {own ? (
          <PageStatus
            loading={shelf.loading}
            error={shelf.error}
            errorMessage="Unable to load your shelf."
            loadingMessage="Loading your shelf…"
            onRetry={shelf.reload}
          />
        ) : null}
        {view === 'games' && shelf.data ? (
          <ShelfReports shelf={shelf.data} reload={shelf.reload} />
        ) : null}
        {view === 'scan' ? <ShelfScan reload={shelf.reload} /> : null}
        {view === 'hardware' && shelf.data ? (
          <ShelfHardware hardware={shelf.data.hardware} reload={shelf.reload} />
        ) : null}
        {view === 'series' ? seriesId ? <SeriesDetail id={seriesId} /> : <SeriesList /> : null}
        {view === 'swaps' ? <ShelfSwaps /> : null}
        {view === 'keys' ? <ShelfKeys /> : null}
      </div>
    </>
  )
}
