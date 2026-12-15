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

let cached: Promise<OneiWorld | null> | null = null

/** One read per page load; scenes are decoration, so failures fall back quietly. */
export function loadOneiWorld(): Promise<OneiWorld | null> {
  if (!cached) {
    cached = withMemberError(worldApi.read(), 'Onei world')
      .then((world) => (Number.isFinite(world?.night) ? world : null))
      .catch(() => null)
  }
  return cached
}

/** For tests: forget the cached read. */
export function resetOneiWorldCache(): void {
  cached = null
}

/** The household's night counted across the whole story, or null until (or unless) the server answers. */
export function useOneiNight(): number | null {
  const [night, setNight] = useState<number | null>(null)
  useEffect(() => {
    let active = true
    void loadOneiWorld().then((world) => {
      if (active && world) {
        const chapter = Number.isFinite(world.chapter) ? Math.max(1, world.chapter) : 1
        setNight((chapter - 1) * (world.nights_in_chapter || 25) + world.night)
      }
    })
    return () => {
      active = false
    }
  }, [])
  return night
}
