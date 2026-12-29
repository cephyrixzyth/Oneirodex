import { useCallback, useEffect, useRef, useState } from 'react'
import {
  addFile,
  addPack,
  addRoom,
  buildLayout,
  copyShared,
  dropLayout,
  fetchFiles,
  fetchLayouts,
  fetchRoom,
  fetchRooms,
  keepCabinet,
  keepLayout,
  moveRoom,
  removeFile,
  removeRoom,
  saveRoom,
  shareLayout,
  type ArcadeCabinet,
  type ArcadeFile,
  type ArcadeLayout,
  type ArcadeRoom,
  type ArcadeRoomCard,
} from '../api/arcade'

type Change = Partial<Omit<ArcadeRoom, 'id' | 'revision' | 'position'>>

/** The member's rooms and files, and every change to them. Changes are saved one after another. */
export function useArcadeBuilder(wanted: number) {
  const [rooms, setRooms] = useState<ArcadeRoomCard[] | null>(null)
  const [most, setMost] = useState(60)
  const [files, setFiles] = useState<ArcadeFile[]>([])
  const [room, setRoom] = useState<ArcadeRoom | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [problem, setProblem] = useState('')
  const [saving, setSaving] = useState(0)
  const [retry, setRetry] = useState(0)
  const [layouts, setLayouts] = useState<ArcadeLayout[]>([])
  /** What could not be taken over from a pack. */
  const [notes, setNotes] = useState<string[]>([])
  /** How much of a large file is on the server, from 0 to 1. */
  const [sent, setSent] = useState<number | null>(null)
  /** The room as the server has it, for the next change. */
  const latest = useRef<ArcadeRoom | null>(null)
  const queue = useRef<Promise<unknown>>(Promise.resolve())

  const show = useCallback((next: ArcadeRoom | null) => {
    latest.current = next
    setRoom(next)
  }, [])
  const refresh = useCallback(async () => {
    const answer = await fetchRooms()
    setRooms(answer.rooms)
    setMost(answer.most)
    return answer.rooms
  }, [])

  useEffect(() => {
    setError(null)
    Promise.all([refresh(), fetchFiles().then((answer) => setFiles(answer.files))]).catch(setError)
  }, [refresh, retry])

  const id = rooms?.find((item) => item.id === wanted)?.id || rooms?.[0]?.id || 0
  useEffect(() => {
    if (!id) {
      show(null)
      return undefined
    }
    let gone = false
    fetchRoom(id).then(
      (answer) => !gone && show(answer.room),
      (err) => !gone && setError(err),
    )
    return () => {
      gone = true
    }
  }, [id, show])

  /** Runs one change after the ones before it. */
  const run = useCallback(<T>(work: () => Promise<T>): Promise<T | null> => {
    setSaving((count) => count + 1)
    setProblem('')
    const done = queue.current.then(work).then(
      (value) => value as T | null,
      (err: Error) => {
        setProblem(err.message || 'That did not work. Try again.')
        return null
      },
    )
    queue.current = done
    return done.finally(() => setSaving((count) => count - 1))
  }, [])

  const save = useCallback(
    (change: Change | ((now: ArcadeRoom) => Change)) =>
      run(async () => {
        const now = latest.current
        if (!now) return
        const body = typeof change === 'function' ? change(now) : change
        try {
          const answer = await saveRoom(now, body)
          if (latest.current?.id === now.id) show(answer.room)
        } catch (err) {
          const answer = await fetchRoom(now.id)
          if (latest.current?.id === now.id) show(answer.room)
          throw err
        }
        await refresh()
      }),
    [run, show, refresh],
  )

  const refreshFiles = async () => setFiles((await fetchFiles()).files)
  const refreshLayouts = useCallback(async () => setLayouts((await fetchLayouts()).layouts), [])
  useEffect(() => {
    // Rooms can be built without them.
    refreshLayouts().catch(() => {})
  }, [refreshLayouts, retry])

  return {
    rooms,
    most,
    files,
    room,
    id,
    error,
    problem,
    saving: saving > 0,
    retry: () => setRetry((count) => count + 1),
    save,
    cabinets: (change: (cabinets: ArcadeCabinet[]) => ArcadeCabinet[]) =>
      save((now) => ({ cabinets: change(now.cabinets) })),
    add: (body: Parameters<typeof addRoom>[0]) =>
      run(async () => {
        const answer = await addRoom(body)
        await refresh()
        return answer.room.id
      }),
    remove: (roomId: number) =>
      run(async () => {
        await removeRoom(roomId)
        await refresh()
      }),
    layouts,
    sent,
    notes,
    forgetNotes: () => setNotes([]),
    keepLayout: (from: ArcadeRoom) =>
      run(async () => {
        await keepLayout(from.id, from.name, '')
        await refreshLayouts()
        return true
      }),
    keepCabinet: (spot: number, name: string) =>
      run(async () => {
        if (!latest.current) return null
        await keepCabinet(latest.current.id, spot, name)
        await refreshLayouts()
        return true
      }),
    shareLayout: (layout: number, shared: boolean) =>
      run(async () => {
        await shareLayout(layout, shared)
        await refreshLayouts()
      }),
    /** Another member's room or cabinet, with its pictures, as an own kept one. */
    copyShared: (layout: number) =>
      run(async () => {
        await copyShared(layout)
        await Promise.all([refreshLayouts(), refreshFiles()])
        return true
      }),
    /** Builds a kept room: here, or as a new room. Gives the room it became. */
    buildLayout: (layout: number, here: boolean) =>
      run(async () => {
        const answer = await buildLayout(layout, (here && latest.current) || undefined)
        await refresh()
        if (here) show(answer.room)
        return answer.room.id
      }),
    dropLayout: (layout: number) =>
      run(async () => {
        await dropLayout(layout)
        await refreshLayouts()
      }),
    move: (roomId: number, step: -1 | 1) =>
      run(async () => setRooms((await moveRoom(roomId, step)).rooms)),
    addFile: (file: File) =>
      run(async () => {
        const answer = await addFile(file, setSent).finally(() => setSent(null))
        setFiles((now) => [answer.file, ...now.filter(({ id: known }) => known !== answer.file.id)])
        return answer.file
      }),
    addPack: (file: File) =>
      run(async () => {
        const { pack } = await addPack(file, setSent).finally(() => setSent(null))
        await refreshFiles()
        setNotes(pack.notes)
        return pack
      }),
    removeFile: (fileId: number) =>
      run(async () => {
        await removeFile(fileId)
        setFiles((now) => now.filter(({ id: known }) => known !== fileId))
        const now = latest.current
        if (now) show((await fetchRoom(now.id)).room)
      }),
  }
}
export type ArcadeBuilder = ReturnType<typeof useArcadeBuilder>
