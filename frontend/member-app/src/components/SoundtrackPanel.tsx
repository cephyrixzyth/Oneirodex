import { useState } from 'react'
import { Button, useResource } from '@oneirodex/ui'
import { fetchSoundtrack } from '../api/music'
import { playTracks } from '../utils/musicPlayer'
import { AddToPlaylist } from './AddToPlaylist'
import { TrackList } from './TrackList'

/** The soundtrack found in the game's folder. Nothing shows when there is none. */
export function SoundtrackPanel({ gameUuid }: { gameUuid: string }) {
  const { data } = useResource(['soundtrack', gameUuid], ({ signal }) =>
    fetchSoundtrack(gameUuid, { signal }),
  )
  const [adding, setAdding] = useState(false)
  if (!data?.length) return null
  return (
    <section className="od-details-page__section" id="soundtrack">
      <h2>Soundtrack</h2>
      <p className="od-btn-bar">
        <Button variant="primary" onClick={() => playTracks(data)}>
          Play all
        </Button>
        <Button onClick={() => setAdding(true)}>Add to a playlist</Button>
      </p>
      <TrackList tracks={data} />
      {adding ? (
        <AddToPlaylist
          trackIds={data.map((track) => track.id)}
          suggestedName={data[0].game.name}
          onClose={() => setAdding(false)}
        />
      ) : null}
    </section>
  )
}
