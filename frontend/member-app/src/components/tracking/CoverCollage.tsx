import { useState } from 'react'
import { collageUrl } from '../../api/tracking'

const PERIODS = { week: 'This week', month: 'This month', year: 'This year', all: 'All time' }

/** Playtime page: the covers of what was played, the biggest for the most played, to save or share. */
export function CoverCollage() {
  const [period, setPeriod] = useState<keyof typeof PERIODS | null>(null)
  const [empty, setEmpty] = useState(false)
  return (
    <section aria-labelledby="playtime-collage-heading">
      <h2 id="playtime-collage-heading">Cover picture</h2>
      <p className="od-playtime__meta">
        The covers of the games you played, bigger the longer you played them. Private games are
        left out, so you can share it.
      </p>
      <div className="od-cbtn-group" role="group" aria-label="Which games">
        {(Object.keys(PERIODS) as (keyof typeof PERIODS)[]).map((id) => (
          <button
            key={id}
            type="button"
            className={`od-cbtn${period === id ? ' is-on' : ''}`}
            aria-pressed={period === id}
            onClick={() => {
              setEmpty(false)
              setPeriod(id)
            }}
          >
            {PERIODS[id]}
          </button>
        ))}
      </div>
      {period && !empty ? (
        <p>
          <img
            className="od-playtime__collage"
            src={collageUrl(period)}
            alt={`Covers of the games you played: ${PERIODS[period].toLowerCase()}`}
            onError={() => setEmpty(true)}
          />
          <a className="od-cbtn" href={collageUrl(period)} download={`played-${period}.jpg`}>
            Save the picture
          </a>
        </p>
      ) : null}
      {empty ? <p role="status">Nothing was played in that time.</p> : null}
    </section>
  )
}
