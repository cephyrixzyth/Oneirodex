import { useEffect, useId, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { saveRating } from '../api/ratings'
import './RatingStars.css'

const STAR_PATH = 'M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8z'

export function ratingLabel(rating: number | null | undefined): string {
  if (!rating) return 'Not rated'
  const stars = rating / 2
  return `${stars} out of 5 stars`
}

/**
 * The member's own rating: five stars in half steps (stored 1-10). Clicking
 * the left half of a star gives a half star; arrow keys step by half a star.
 * Saving is immediate, and the tier list follows from it.
 */
export function RatingStars({
  gameUuid,
  value,
  onChange,
}: {
  gameUuid: string
  value: number | null | undefined
  onChange?: (rating: number | null) => void
}) {
  const [rating, setRating] = useState<number | null>(value ?? null)
  const [hover, setHover] = useState<number | null>(null)
  const [error, setError] = useState('')
  const clipBase = `od-rating-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`

  useEffect(() => setRating(value ?? null), [value])

  async function commit(next: number | null) {
    const previous = rating
    setRating(next)
    setError('')
    try {
      const saved = await saveRating(gameUuid, { rating: next })
      setRating(saved.rating)
      onChange?.(saved.rating)
    } catch {
      setRating(previous)
      setError('Could not save your rating.')
    }
  }

  function pointValue(event: MouseEvent<HTMLButtonElement>, star: number): number {
    const box = event.currentTarget.getBoundingClientRect()
    const left = box.width > 0 && event.clientX - box.left < box.width / 2
    return star * 2 - (left ? 1 : 0)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const current = rating || 0
    let next: number | null = null
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = Math.min(10, current + 1)
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = Math.max(0, current - 1)
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = 10
    else return
    event.preventDefault()
    void commit(next || null)
  }

  const shown = hover ?? rating ?? 0

  return (
    <div className="od-rating">
      <div
        className="od-rating__stars"
        role="slider"
        tabIndex={0}
        aria-label="Your rating"
        aria-valuemin={0}
        aria-valuemax={10}
        aria-valuenow={rating || 0}
        aria-valuetext={ratingLabel(rating)}
        onKeyDown={onKeyDown}
        onMouseLeave={() => setHover(null)}
      >
        {[1, 2, 3, 4, 5].map((star) => {
          const fill = shown >= star * 2 ? 'full' : shown === star * 2 - 1 ? 'half' : 'empty'
          return (
            <button
              key={star}
              type="button"
              tabIndex={-1}
              className={`od-rating__star is-${fill}`}
              aria-label={`${star} star${star > 1 ? 's' : ''}`}
              onMouseMove={(event) => setHover(pointValue(event, star))}
              onClick={(event) => {
                const next = pointValue(event, star)
                void commit(next === rating ? null : next)
              }}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <defs>
                  <clipPath id={`${clipBase}-half-${star}`}>
                    <rect x="0" y="0" width="12" height="24" />
                  </clipPath>
                </defs>
                <path d={STAR_PATH} className="od-rating__outline" />
                {fill === 'full' ? <path d={STAR_PATH} className="od-rating__fill" /> : null}
                {fill === 'half' ? (
                  <path
                    d={STAR_PATH}
                    className="od-rating__fill"
                    clipPath={`url(#${clipBase}-half-${star})`}
                  />
                ) : null}
              </svg>
            </button>
          )
        })}
      </div>
      <span className="od-rating__text">{rating ? ratingLabel(rating) : 'Rate it'}</span>
      {error ? (
        <span className="od-rating__error" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  )
}
