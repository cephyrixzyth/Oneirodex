import { Link } from 'react-router-dom'
import { useResource } from '@oneirodex/ui'
import { fetchSpendingSummary, sumsText } from '../../api/tracking'
import '../ThingFields.css'

/** Playtime page: everything the member spent inside games. Nothing noted, nothing shown. */
export function SpendingTotals() {
  const { data } = useResource(['spending'], fetchSpendingSummary)
  if (!data?.total.length) return null
  return (
    <section aria-labelledby="playtime-spending-heading">
      <h2 id="playtime-spending-heading">Spent in games</h2>
      <p>
        {sumsText(data.total)} in all
        {data.years.length > 1
          ? `: ${data.years.map((year) => `${sumsText(year.spent)} in ${year.year}`).join(', ')}`
          : ''}
        .
      </p>
      <ul className="od-thing-list">
        {data.games.map((game) => (
          <li key={game.uuid} className="od-thing-row">
            <Link to={`/game_details/${game.uuid}`}>{game.name}</Link>
            <span>{sumsText(game.spent)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
