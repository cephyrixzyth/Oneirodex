import { useEffect, useState } from 'react'
import { fetchVoiceDoor, HOUSEHOLD_LOBBY, type VoiceDoor } from '../api/voice'

/** Who is in a room, looked at again now and then. Null until the server has answered. */
export function useVoiceDoor(room = HOUSEHOLD_LOBBY, every = 15_000) {
  const [door, setDoor] = useState<VoiceDoor | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    const look = () => {
      if (document.hidden) return
      fetchVoiceDoor(room, { signal: controller.signal })
        .then(setDoor)
        .catch(() => setDoor((old) => old))
    }
    setDoor(null)
    look()
    const timer = every ? window.setInterval(look, every) : 0
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [room, every])
  return door
}
/** Is household voice on? False until the server has said so. */
export const useVoiceOn = () => Boolean(useVoiceDoor(HOUSEHOLD_LOBBY, 0)?.enabled)
