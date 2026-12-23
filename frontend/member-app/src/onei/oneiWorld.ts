import { useEffect, useState } from 'react'
import { memberResource, withMemberError } from '../api/client'

/**
 * The household's city (phase 2): the chapter and night are counted on the
 * server, shared by every member, and moved forward by household milestones.
 * See oneirodex/utils/onei_world.py.
 */
export interface OneiWorld {
  chapter: number
  night: number
  nights_in_chapter: number
  started_on: string
  milestones: Array<{ id: string; label: string; reached: boolean }>
}

const worldApi = memberResource((request) => ({
  read: (signal?: AbortSignal) => request<OneiWorld>('/api/onei/world', { signal }),
}))

/** The night changes once a day; an hour keeps a tab left open overnight honest. */
const WORLD_TTL_MS = 60 * 60 * 1000

let cached: Promise<OneiWorld | null> | null = null
let cachedAt = 0

/** One read per hour; scenes are decoration, so failures fall back quietly. */
export function loadOneiWorld(): Promise<OneiWorld | null> {
  if (!cached || Date.now() - cachedAt > WORLD_TTL_MS) {
    const read = withMemberError(worldApi.read(), 'Onei world')
      .then((world) => (Number.isFinite(world?.night) ? world : null))
      .catch(() => null)
    cached = read
    cachedAt = Date.now()
    // A failed read is not worth remembering: the next scene asks again.
    void read.then((world) => {
      if (!world && cached === read) cached = null
    })
  }
  return cached
}

/** For tests: forget the cached read. */
export function resetOneiWorldCache(): void {
  cached = null
  cachedAt = 0
}

/** The household's night counted across the whole story, or null until (or unless) the server answers. */
export function useOneiNight(): number | null {
  const [night, setNight] = useState<number | null>(null)
  useEffect(() => {
    let active = true
    const read = () =>
      void loadOneiWorld().then((world) => {
        if (active && world) {
          const chapter = Number.isFinite(world.chapter) ? Math.max(1, world.chapter) : 1
          setNight((chapter - 1) * (world.nights_in_chapter || 25) + world.night)
        }
      })
    read()
    const timer = window.setInterval(read, WORLD_TTL_MS)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [])
  return night
}
