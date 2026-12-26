import type { ReactNode } from 'react'
import type { Track } from '../api/music'
import { currentTrack, playTracks, usePlayer } from '../utils/musicPlayer'
import './TrackList.css'

/** Tracks to press; pressing one plays the list from there. */
export function TrackList({
  tracks,
  showGame = false,
  action,
}: {
  tracks: Track[]
  showGame?: boolean
  action?: (track: Track, index: number) => ReactNode
}) {
  const now = currentTrack(usePlayer())
  return (
    <ol className="od-tracks">
      {tracks.map((track, index) => (
        <li key={`${track.id}-${index}`} aria-current={now?.id === track.id || undefined}>
          <button
            type="button"
            className="od-tracks__play"
            onClick={() => playTracks(tracks, index)}
          >
            <span className="od-tracks__number" aria-hidden="true">
              {index + 1}
            </span>
            <span>
              {track.title}
              {showGame ? <span className="od-tracks__game">{track.game.name}</span> : null}
            </span>
          </button>
          {action?.(track, index)}
        </li>
      ))}
    </ol>
  )
}
