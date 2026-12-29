import { useResource } from '@oneirodex/ui'
import { fetchSpeedrunRecords } from '../../api/tracking'
import { formatLocaleDate } from '../../utils/formatLocaleDate'
import { timeText } from '../scores/scoreText'
import '../ThingFields.css'

/** Game page: the world's fastest times, when the admin turned them on and the game is known there. */
export function SpeedrunRecords({ gameUuid }: { gameUuid: string }) {
  const { data } = useResource(['speedrun-records', gameUuid], ({ signal }) =>
    fetchSpeedrunRecords(gameUuid, { signal }),
  )
  if (!data?.records.length) return null
  return (
    <section>
      <h3 className="od-household__heading">World records</h3>
      <ul className="od-thing-list">
        {data.records.map((record) => (
          <li key={record.category} className="od-thing-row">
            <span>
              {record.category}
              <span className="od-household__quiet">
                {[record.by, record.date ? formatLocaleDate(record.date) : '']
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </span>
            {record.url ? (
              <a href={record.url} target="_blank" rel="noreferrer">
                {timeText(record.ms)}
              </a>
            ) : (
              <strong>{timeText(record.ms)}</strong>
            )}
          </li>
        ))}
      </ul>
      <p className="od-household__quiet">
        Times from{' '}
        <a href={data.url ?? 'https://www.speedrun.com/'} target="_blank" rel="noreferrer">
          speedrun.com
        </a>
        , shared under{' '}
        <a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noreferrer">
          CC BY-NC 4.0
        </a>
        .
      </p>
    </section>
  )
}
