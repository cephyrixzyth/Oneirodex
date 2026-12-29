import * as THREE from 'three'
import { arcadeFileUrl, type ArcadeAttract } from '../api/arcade'
import { loadPicture, type Face } from './cabinetRoom'
import type { ArcadeSettings } from './settings'

const NEAR = 5.5
const SLIDE_MS = 4200

interface Show {
  face: Face
  video?: HTMLVideoElement
  texture?: THREE.VideoTexture
  sound?: HTMLAudioElement
  pictures: string[]
  next: number
  at: number
}

/** The nearest machines nobody plays show their clip, or pictures of the game in turn. */
export function createAttract(ask: (uuid: string) => Promise<ArcadeAttract>) {
  const answers = new Map<string, ArcadeAttract | null>()
  const shows = new Map<Face, Show>()

  function answer(uuid: string) {
    const known = answers.get(uuid)
    if (known !== undefined) return known
    answers.set(uuid, null)
    ask(uuid).then(
      (value) => answers.set(uuid, value),
      () => answers.set(uuid, { clip: null, pictures: [] }),
    )
    return null
  }
  function stop(show: Show) {
    shows.delete(show.face)
    show.video?.pause()
    show.video?.removeAttribute('src')
    show.sound?.pause()
    if (show.texture) {
      if (show.face.material.uniforms.map.value === show.texture) show.face.rest()
      show.texture.dispose()
    }
  }
  function begin(face: Face, now: number) {
    const uuid = face.game?.uuid
    const { cabinet } = face
    const own = cabinet.clip ? arcadeFileUrl(cabinet.clip) : null
    const found = uuid ? answer(uuid) : null
    if (!own && !found) return
    const show: Show = { face, pictures: found?.pictures || [], next: 0, at: now }
    const clip = own || found?.clip
    if (clip) {
      const video = document.createElement('video')
      video.muted = true
      video.loop = true
      video.playsInline = true
      video.preload = 'auto'
      video.src = clip
      video.onloadeddata = () => {
        if (shows.get(face) !== show) return
        const texture = new THREE.VideoTexture(video)
        texture.colorSpace = THREE.SRGBColorSpace
        texture.generateMipmaps = false
        show.texture = texture
        face.show(texture, video.videoWidth / video.videoHeight || 4 / 3, 240)
      }
      void video.play().catch(() => {})
      show.video = video
    }
    if (cabinet.sound) {
      show.sound = new Audio(arcadeFileUrl(cabinet.sound))
      show.sound.loop = true
    }
    shows.set(face, show)
  }

  return {
    /** `busy` is the machine somebody plays. */
    tick(
      now: number,
      faces: (Face | null)[],
      from: { x: number; z: number; offset: number },
      busy: Face | null,
      /** Machines that show something else now. */
      taken: (face: Face) => boolean,
      settings: ArcadeSettings,
      most: number,
    ) {
      const away = (face: Face) =>
        Math.hypot(face.spot.x - from.x, face.spot.z + from.offset - from.z)
      const near = settings.attract
        ? faces
            .filter((face): face is Face => Boolean(face?.game) && face !== busy && !taken(face!))
            .filter((face) => away(face) < NEAR)
            .sort((a, b) => away(a) - away(b))
            .slice(0, most)
        : []
      for (const show of [...shows.values()]) if (!near.includes(show.face)) stop(show)
      near.forEach((face, i) => {
        const show = shows.get(face)
        if (!show) {
          begin(face, now)
          return
        }
        const loud =
          settings.attractSound && !busy && i === 0
            ? settings.volume * Math.max(0, 1 - away(face) / 3)
            : 0
        if (show.video) {
          show.video.muted = loud === 0 || Boolean(show.sound)
          show.video.volume = loud
          if (show.video.paused) void show.video.play().catch(() => {})
        }
        if (show.sound) {
          show.sound.volume = loud
          if (loud && show.sound.paused) void show.sound.play().catch(() => {})
          else if (!loud) show.sound.pause()
        }
        if (!show.video && show.pictures.length && now - show.at > SLIDE_MS) {
          show.at = now
          const { game } = face
          void loadPicture(show.pictures[show.next++ % show.pictures.length]).then((art) => {
            if (!art || shows.get(face) !== show || face.game !== game) return
            face.picture = art
            face.redraw(face.prompt, true)
          })
        }
      })
    },
    /** Stops a cabinet's show: somebody plays it now, or its game changed. */
    drop(face: Face) {
      const show = shows.get(face)
      if (show) stop(show)
    },
    pause() {
      for (const show of shows.values()) {
        show.video?.pause()
        show.sound?.pause()
      }
    },
    clear() {
      for (const show of [...shows.values()]) stop(show)
    },
  }
}
