import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchFriendsList, fetchSocialStatus } from './socialCompanionApi'

/**
 * Live friends + presence for the stay-open social companion.
 */
export function useSocialCompanion({ enabled = true, sseEnabled = false }: LooseProps = {}) {
  const [friends, setFriends] = useState<any[]>([])
  const [status, setStatus] = useState<any>(null)
  const [error, setError] = useState<any>(null)
  const [loading, setLoading] = useState(Boolean(enabled))

  // Reloads overlap (poll, stream events, manual); only the newest may land.
  const reloadSeq = useRef(0)

  const reload = useCallback(
    async ({ signal }: LooseProps = {}) => {
      if (!enabled) return
      const seq = ++reloadSeq.current
      try {
        const [friendData, socialStatus] = await Promise.all([
          fetchFriendsList({ signal }),
          fetchSocialStatus({ signal }),
        ])
        if (seq !== reloadSeq.current) return
        setFriends(Array.isArray(friendData?.friends) ? friendData.friends : [])
        setStatus(socialStatus)
        setError(null)
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setError(err)
        }
      } finally {
        setLoading(false)
      }
    },
    [enabled],
  )

  useEffect(() => {
    if (!enabled) return undefined
    const controller = new AbortController()
    setLoading(true)
    void reload({ signal: controller.signal })

    let source: EventSource | null | undefined
    let sseLive = false
    let timer = 0
    let sseTimer = 0

    let eventTimer = 0

    function poll() {
      // Every tab runs this dock; a hidden one has nobody to show it to.
      if (document.visibilityState === 'hidden') return
      void reload()
    }

    // A burst of stream events (several friends at once) becomes one reload.
    function reloadSoon() {
      window.clearTimeout(eventTimer)
      eventTimer = window.setTimeout(poll, 400)
    }

    function onVisible() {
      if (document.visibilityState === 'visible') reloadSoon()
    }
    document.addEventListener('visibilitychange', onVisible)

    function startPoll() {
      window.clearInterval(timer)
      timer = window.setInterval(poll, sseLive ? 120000 : 30000)
    }

    function connectSse() {
      try {
        source = new EventSource('/api/activity/stream')
        source.addEventListener('hello', () => {
          sseLive = true
          startPoll()
        })
        source.addEventListener('presence', () => {
          sseLive = true
          reloadSoon()
        })
        source.addEventListener('activity', () => {
          sseLive = true
          reloadSoon()
        })
        source.onerror = () => {
          sseLive = false
          startPoll()
        }
      } catch {
        source = null
        sseLive = false
      }
    }

    // Poll immediately so Discover/Library APIs are never starved by SSE.
    startPoll()
    if (sseEnabled) {
      // Defer SSE briefly so the first page fetch wave can finish.
      sseTimer = window.setTimeout(connectSse, 1500)
    }

    return () => {
      controller.abort()
      window.clearInterval(timer)
      window.clearTimeout(sseTimer)
      window.clearTimeout(eventTimer)
      document.removeEventListener('visibilitychange', onVisible)
      source?.close()
    }
  }, [enabled, reload, sseEnabled])

  const accepted = useMemo(() => friends.filter((row) => row.status === 'accepted'), [friends])
  const pendingIncoming = useMemo(
    () => friends.filter((row) => row.direction === 'incoming' && row.status === 'pending'),
    [friends],
  )
  const onlineCount = useMemo(
    () =>
      accepted.filter((row) => {
        const presence = row.user?.presence?.status
        return presence === 'online' || presence === 'in-game' || presence === 'away'
      }).length,
    [accepted],
  )

  return {
    friends,
    accepted,
    pendingIncoming,
    status,
    onlineCount,
    pendingCount: status?.pending_incoming ?? pendingIncoming.length,
    nowPlaying: Array.isArray(status?.now_playing) ? status.now_playing : [],
    loading,
    error,
    reload,
  }
}
