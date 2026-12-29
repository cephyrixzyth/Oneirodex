import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { addFile, fetchChannels, fetchFiles, type ArcadeCabinet } from '../api/arcade'
import { audioUrl, fetchMix, fetchSoundtrack, type Track } from '../api/music'
import type { Arcade } from './arcadeScene'
import type { Song } from './den/musicPlayer'

const song = (track: Track): Song => ({
  title: track.title,
  url: audioUrl(track),
  album: track.game.name,
})
/** Once per visit: a jukebox and every TV ask for the same. */
function once<T>(ask: () => Promise<T>) {
  let answer: Promise<T> | null = null
  return () => {
    answer ||= ask().catch((error) => {
      answer = null
      throw error
    })
    return answer
  }
}

/** What the arcade asks the page for besides games: channels, music, a place for photos. */
export function useArcadeExtras(arcade: RefObject<Arcade | null>) {
  /** Set by the page: photos may be hung up here. */
  const hanging = useRef(false)
  const [ar, setAr] = useState(false)
  useEffect(() => {
    let gone = false
    navigator.xr?.isSessionSupported('immersive-ar').then(
      (supported) => !gone && setAr(supported),
      () => {},
    )
    return () => {
      gone = true
    }
  }, [])
  const onPhoto = useCallback(
    (photo: Blob) => {
      const now = new Date()
      const name = `Photo ${now.toLocaleDateString()} ${now.toLocaleTimeString()}.jpg`
      const hang = hanging.current
      addFile(new File([photo], name.replace(/[/\\]/g, '-'), { type: 'image/jpeg' })).then(
        ({ file }) => {
          if (hang) arcade.current?.hang(file.id)
          arcade.current?.tell(
            hang
              ? 'Your photo hangs on the wall. Point at it to move it.'
              : 'Your photo is kept with your files, under Build my arcade.',
          )
        },
        (error: Error) => arcade.current?.tell(`The photo was not kept. ${error.message}`),
      )
    },
    [arcade],
  )
  const host = useMemo(
    () => ({
      channels: once(() => fetchChannels().then(({ channels }) => channels)),
      /** The member's own sounds first, then every soundtrack in turn. */
      songs: once(async () => {
        const [own, all] = await Promise.all([
          fetchFiles().then(
            ({ files }) => files.filter(({ kind }) => kind === 'sound'),
            () => [],
          ),
          fetchMix('all').catch(() => [] as Track[]),
        ])
        return [...own.map(({ title, url }): Song => ({ title, url })), ...all.map(song)]
      }),
      soundtrack: (uuid: string) => fetchSoundtrack(uuid).then((tracks) => tracks.map(song)),
      onPhoto,
    }),
    [onPhoto],
  )
  return { host, ar, hanging }
}

/** Up to four cabinets for the real room: the one at hand, and the ones after it. */
export function forRealRoom(cabinets: ArcadeCabinet[], at: number) {
  const playable = cabinets.filter(({ games }) => games.length)
  const first = Math.max(
    0,
    playable.findIndex(({ spot }) => spot === at),
  )
  return [...playable.slice(first), ...playable.slice(0, first)].slice(0, 4)
}
