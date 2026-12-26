import { useState } from 'react'
import { Link } from 'react-router-dom'
import { clockTime } from '../utils/clockTime'
import { coverUrl } from '../utils/coverUrl'
import {
  closePlayer,
  currentTrack,
  next,
  previous,
  readVolume,
  seek,
  setVolume,
  toggle,
  usePlayer,
} from '../utils/musicPlayer'
import './MusicPlayerBar.css'

const SHAPES = {
  previous: 'M6 5h2v14H6zM19 5v14L9 12z',
  play: 'M7 4l13 8-13 8z',
  pause: 'M6 5h4v14H6zM14 5h4v14h-4z',
  next: 'M16 5h2v14h-2zM5 5l10 7-10 7z',
  close:
    'M6.4 5L12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z',
}

function BarButton({
  label,
  shape,
  onClick,
  disabled,
}: {
  label: string
  shape: keyof typeof SHAPES
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className="od-music-bar__button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={SHAPES[shape]} fill="currentColor" />
      </svg>
    </button>
  )
}

/** What is playing, along the bottom of every page while there is a queue. */
export function MusicPlayerBar() {
  const state = usePlayer()
  const [volume, setVolumeShown] = useState(readVolume)
  const track = currentTrack(state)
  if (!track) return null
  return (
    <section className="od-music-bar" aria-label="Music player">
      <img src={coverUrl(track.game.cover_url)} alt="" />
      <div className="od-music-bar__name">
        <strong>{track.title}</strong>
        {state.error ? (
          <span role="alert">{state.error}</span>
        ) : (
          <Link to={`/game_details/${encodeURIComponent(track.game.uuid)}`}>{track.game.name}</Link>
        )}
      </div>
      <div className="od-music-bar__buttons">
        <BarButton label="Previous track" shape="previous" onClick={previous} />
        <BarButton
          label={state.playing ? 'Pause' : 'Play'}
          shape={state.playing ? 'pause' : 'play'}
          onClick={toggle}
        />
        <BarButton
          label="Next track"
          shape="next"
          onClick={next}
          disabled={state.index + 1 >= state.queue.length}
        />
      </div>
      <div className="od-music-bar__time">
        <span>{clockTime(state.time)}</span>
        <input
          type="range"
          aria-label="Position"
          aria-valuetext={clockTime(state.time)}
          min={0}
          max={Math.max(1, Math.floor(state.duration))}
          value={Math.min(state.time, state.duration || state.time)}
          onChange={(event) => seek(Number(event.target.value))}
        />
        <span>{state.duration ? clockTime(state.duration) : ''}</span>
      </div>
      <input
        className="od-music-bar__volume"
        type="range"
        aria-label="Volume"
        min={0}
        max={1}
        step={0.05}
        value={volume}
        onChange={(event) => {
          const value = Number(event.target.value)
          setVolumeShown(value)
          setVolume(value)
        }}
      />
      <BarButton label="Stop and close the player" shape="close" onClick={closePlayer} />
    </section>
  )
}
