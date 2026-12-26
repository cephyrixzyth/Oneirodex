import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, confirmAction, useResource, useShellConfig } from '@oneirodex/ui'
import {
  changePlaylist,
  fetchMix,
  fetchMusic,
  fetchPlaylist,
  fetchSoundtrack,
  findSoundtracks,
  removePlaylist,
  type MixKind,
  type Playlist,
  type Track,
} from '../api/music'
import { ContextBar } from '../chrome/ContextBar'
import { AddToPlaylist } from '../components/AddToPlaylist'
import { EmptyNote } from '../components/EmptyNote'
import { PageStatus } from '../components/PageStatus'
import { TrackList } from '../components/TrackList'
import { coverUrl } from '../utils/coverUrl'
import { playTracks } from '../utils/musicPlayer'
import { showToast } from '../utils/toast'
import './MusicPage.css'

const MIXES: { kind: MixKind; name: string; about: string; empty: string }[] = [
  {
    kind: 'all',
    name: 'Everything',
    about: 'Up to 100 tracks from the whole library',
    empty: 'There are no soundtracks yet.',
  },
  {
    kind: 'recent',
    name: 'Lately played',
    about: 'From the games you played last',
    empty: 'None of the games you played lately has a soundtrack here.',
  },
  {
    kind: 'favorites',
    name: 'Favorites',
    about: 'From your favorite games',
    empty: 'None of your favorites has a soundtrack here.',
  },
]

/** The library's soundtracks as one jukebox: mixes, playlists and every game's own. */
export function MusicPage() {
  const shell = useShellConfig()
  const { data, loading, error, reload } = useResource(['music'], ({ signal }) =>
    fetchMusic({ signal }),
  )
  const [open, setOpen] = useState<number | null>(null)
  const [adding, setAdding] = useState<{ tracks: Track[]; name: string } | null>(null)
  /** Counts additions, so an open playlist is read again instead of saving an old list. */
  const [added, setAdded] = useState(0)
  const [looking, setLooking] = useState('')
  const canFind = shell.role === 'admin' || shell.role === 'librarian'

  /** Run something started by a press, and say so if it fails. */
  async function press(work: () => Promise<unknown>) {
    try {
      await work()
    } catch (err) {
      showToast((err as Error)?.message || 'That didn’t work. Try again.', 'error')
    }
  }

  async function find() {
    setLooking('Looking through the library…')
    await press(async () => {
      const found = await findSoundtracks((count) => setLooking(`Looking… ${count} so far`))
      showToast(found === 1 ? '1 game has a soundtrack' : `${found} games have a soundtrack`)
    })
    setLooking('')
    reload()
  }

  async function mix(kind: MixKind, empty: string) {
    const tracks = await fetchMix(kind)
    if (tracks.length) playTracks(tracks)
    else showToast(empty)
  }

  const albums = data?.albums ?? []
  const playlists = data?.playlists ?? []
  const count = albums.length === 1 ? '1 soundtrack' : `${albums.length} soundtracks`
  return (
    <>
      {shell.enableNewChrome ? (
        <ContextBar
          summary={data ? count : null}
          actions={
            canFind ? (
              <button
                type="button"
                className="od-cbtn"
                disabled={Boolean(looking)}
                onClick={() => void find()}
              >
                {looking || 'Look for soundtracks'}
              </button>
            ) : null
          }
        />
      ) : null}
      <div className="od-more-page od-music">
        <PageStatus
          loading={loading}
          error={error}
          errorMessage="Unable to load the music."
          loadingMessage="Loading music…"
          onRetry={reload}
        />
        {data && !albums.length ? (
          <EmptyNote>
            No soundtracks yet. Put music files in a folder named “Soundtrack” or “OST” inside a
            game’s folder, and they appear here after the next scan.
          </EmptyNote>
        ) : null}
        {albums.length ? (
          <>
            <section aria-labelledby="music-mixes">
              <h2 id="music-mixes">Mixes</h2>
              <div className="od-music__cards">
                {MIXES.map(({ kind, name, about, empty }) => (
                  <button
                    key={kind}
                    type="button"
                    className="od-music__card"
                    onClick={() => void press(() => mix(kind, empty))}
                  >
                    <strong>{name}</strong>
                    <span>{about}</span>
                  </button>
                ))}
              </div>
            </section>
            {playlists.length ? (
              <section aria-labelledby="music-playlists">
                <h2 id="music-playlists">Your playlists</h2>
                <div className="od-music__cards">
                  {playlists.map((list) => (
                    <button
                      key={list.id}
                      type="button"
                      className="od-music__card"
                      aria-expanded={open === list.id}
                      onClick={() => setOpen(open === list.id ? null : list.id)}
                    >
                      <strong>{list.name}</strong>
                      <span>{list.tracks === 1 ? '1 track' : `${list.tracks} tracks`}</span>
                    </button>
                  ))}
                </div>
                {open !== null ? (
                  <PlaylistPanel
                    key={`${open}-${added}`}
                    id={open}
                    added={added}
                    onChanged={reload}
                    onGone={() => {
                      setOpen(null)
                      reload()
                    }}
                  />
                ) : null}
              </section>
            ) : null}
            <section aria-labelledby="music-albums">
              <h2 id="music-albums">Soundtracks</h2>
              <ul className="od-music__albums">
                {albums.map((album) => (
                  <li key={album.uuid}>
                    <Link to={`/game_details/${encodeURIComponent(album.uuid)}#soundtrack`}>
                      <img src={coverUrl(album.cover_url)} alt="" loading="lazy" />
                      <strong>{album.name}</strong>
                      <span>{album.tracks === 1 ? '1 track' : `${album.tracks} tracks`}</span>
                    </Link>
                    <div className="od-music__album-buttons">
                      <Button
                        size="sm"
                        aria-label={`Play ${album.name}`}
                        onClick={() =>
                          void press(async () => playTracks(await fetchSoundtrack(album.uuid)))
                        }
                      >
                        Play
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Add ${album.name} to a playlist`}
                        onClick={() =>
                          void press(async () =>
                            setAdding({
                              tracks: await fetchSoundtrack(album.uuid),
                              name: album.name,
                            }),
                          )
                        }
                      >
                        Add
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </>
        ) : null}
      </div>
      {adding ? (
        <AddToPlaylist
          trackIds={adding.tracks.map((track) => track.id)}
          suggestedName={adding.name}
          onClose={() => {
            setAdding(null)
            setAdded((n) => n + 1)
            reload()
          }}
        />
      ) : null}
    </>
  )
}

function PlaylistPanel({
  id,
  added,
  onChanged,
  onGone,
}: {
  id: number
  added: number
  onChanged: () => void
  onGone: () => void
}) {
  const { data, loading, error, reload } = useResource(
    ['playlist', id, added],
    ({ signal }) => fetchPlaylist(id, { signal }),
    // Its order is saved as a whole, so it always starts from the server's.
    { staleTime: 0, gcTime: 0 },
  )
  const [changed, setChanged] = useState<Playlist | null>(null)
  const [name, setName] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const list = changed ?? data

  async function save(change: Parameters<typeof changePlaylist>[1]) {
    setProblem('')
    try {
      setChanged(await changePlaylist(id, change))
      setName(null)
      onChanged()
    } catch (err) {
      setProblem((err as Error)?.message || 'Couldn’t change the playlist.')
    }
  }

  async function remove() {
    const sure = await confirmAction({
      title: `Delete ${list?.name}?`,
      body: 'The music itself stays where it is.',
      confirmLabel: 'Delete playlist',
      tone: 'danger',
    })
    if (!sure) return
    try {
      await removePlaylist(id)
      onGone()
    } catch (err) {
      setProblem((err as Error)?.message || 'Couldn’t delete the playlist.')
    }
  }

  if (!list) {
    return (
      <PageStatus
        loading={loading}
        error={error}
        errorMessage="Unable to load the playlist."
        loadingMessage="Loading playlist…"
        onRetry={reload}
        inline
      />
    )
  }
  const { tracks } = list
  function moved(from: number, to: number) {
    const ids = tracks.map((track) => track.id)
    ids.splice(to, 0, ...ids.splice(from, 1))
    return ids
  }
  return (
    <div className="od-music__playlist">
      <div className="od-btn-bar">
        <Button variant="primary" disabled={!tracks.length} onClick={() => playTracks(tracks)}>
          Play
        </Button>
        {name === null ? (
          <Button variant="ghost" onClick={() => setName(list.name)}>
            Rename
          </Button>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void save({ name })
            }}
          >
            <input
              type="text"
              aria-label="Playlist name"
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />{' '}
            <Button type="submit">Save</Button>
          </form>
        )}
        <Button variant="ghost" onClick={() => void remove()}>
          Delete
        </Button>
      </div>
      {problem ? <p role="alert">{problem}</p> : null}
      <TrackList
        tracks={tracks}
        showGame
        action={(track, index) => (
          <span className="od-music__track-buttons">
            <Button
              size="sm"
              variant="ghost"
              disabled={index === 0}
              aria-label={`Move ${track.title} up`}
              onClick={() => void save({ tracks: moved(index, index - 1) })}
            >
              ↑
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={index === tracks.length - 1}
              aria-label={`Move ${track.title} down`}
              onClick={() => void save({ tracks: moved(index, index + 1) })}
            >
              ↓
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Take ${track.title} off`}
              onClick={() =>
                void save({ tracks: tracks.filter((_, at) => at !== index).map((row) => row.id) })
              }
            >
              Remove
            </Button>
          </span>
        )}
      />
    </div>
  )
}
