import { useEffect, useRef, useState } from 'react'
import {
  fetchOwnRoom,
  saveOwnRoom,
  visitRoom,
  type MemberRoom,
  type OwnRoom,
} from '../api/memberRoom'
import type { RoomPiece } from './roomPieces'

const SAVE_AFTER_MS = 700

/** The member's arrangement, saved as it changes, and the friend being visited. */
export function useOwnRoom(open: boolean, onTheme: (theme: string) => void) {
  const [own, setOwn] = useState<OwnRoom | null>(null)
  const [visit, setVisit] = useState<{ id: number; name: string; pieces: RoomPiece[] } | null>(null)
  const [saved, setSaved] = useState('')
  const waiting = useRef<{ timer: number; room: MemberRoom } | null>(null)
  const openIn = useRef(onTheme)
  openIn.current = onTheme

  useEffect(() => {
    if (!open) {
      setVisit(null)
      return undefined
    }
    const controller = new AbortController()
    fetchOwnRoom({ signal: controller.signal }).then(
      (data) => {
        if (!data?.room) return
        setOwn(data)
        if (data.room.theme) openIn.current(data.room.theme)
      },
      // The catalog room works without it; arranging is simply not offered.
      () => {},
    )
    return () => controller.abort()
  }, [open])

  const save = () => {
    if (!waiting.current) return
    window.clearTimeout(waiting.current.timer)
    const { room } = waiting.current
    waiting.current = null
    saveOwnRoom(room).then(
      () => setSaved('Saved.'),
      (error: unknown) =>
        setSaved(error instanceof Error ? error.message : 'This change could not be saved.'),
    )
  }
  const saveNow = useRef(save)
  saveNow.current = save
  useEffect(() => () => saveNow.current(), [])

  return {
    own,
    visit,
    saved,
    pieces: visit?.pieces ?? own?.room.pieces ?? NONE,
    change(room: MemberRoom) {
      if (!own) return
      setOwn({ ...own, room })
      setSaved('Saving…')
      window.clearTimeout(waiting.current?.timer)
      waiting.current = { room, timer: window.setTimeout(() => saveNow.current(), SAVE_AFTER_MS) }
    },
    async visitFriend(id: number) {
      try {
        const room = await visitRoom(id)
        setVisit({ id, name: room.owner.name, pieces: room.pieces })
        openIn.current(room.theme)
      } catch (error: unknown) {
        setSaved(error instanceof Error ? error.message : 'That room is closed right now.')
      }
    },
    goHome() {
      setVisit(null)
      openIn.current(own?.room.theme ?? '')
    },
  }
}

const NONE: RoomPiece[] = []
