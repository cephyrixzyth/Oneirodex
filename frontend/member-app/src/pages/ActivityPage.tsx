import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button, useShellConfig, t } from '@oneirodex/ui'
import {
  acceptFriend as apiAcceptFriend,
  fetchActivity,
  fetchFriends,
  fetchSocialStatus as fetchSocial,
  rejectFriend as apiRejectFriend,
  removeFriend as apiRemoveFriend,
  requestFriend as apiRequestFriend,
} from '../api/social'
import { ContextBar } from '../chrome/ContextBar'
import { MemberBoard } from '../components/MemberBoard'
import { PageStatus } from '../components/PageStatus'
import { VoiceLobby } from '../components/VoiceLobby'

function presenceLabel(status: any) {
  if (status === 'in-game') return 'In game'
  if (status === 'online') return 'Online'
  if (status === 'away') return t('Away')
  return 'Offline'
}

const PANEL_LABELS = {
  playing: 'Now playing',
  friends: 'Friends',
  recent: 'Recent',
  voice: 'Voice lobby',
}
const defaultLayout = () => [
  { id: 'playing', x: 0, y: 0, w: 6, h: 1 },
  { id: 'friends', x: 6, y: 0, w: 6, h: 1 },
  { id: 'recent', x: 0, y: 1, w: 6, h: 1 },
  { id: 'voice', x: 6, y: 1, w: 6, h: 1 },
]

const ACTIVITY_VIEWS = [
  { id: 'all', label: 'Everyone' },
  { id: 'friends', label: 'Friends only' },
]

export function ActivityPage() {
  const shellConfig = useShellConfig()
  // A voice link from a friend names its room.
  const [params] = useSearchParams()
  const useNewChrome = Boolean(shellConfig.enableNewChrome)
  const [data, setData] = useState<any>(null)
  const [social, setSocial] = useState<any>(null)
  const [friends, setFriends] = useState<any[]>([])
  const [friendName, setFriendName] = useState('')
  const [error, setError] = useState<any>(null)
  const [friendMsg, setFriendMsg] = useState<any>(null)
  const [friendsOnly, setFriendsOnly] = useState(false)

  const reload = useCallback(() => {
    const controller = new AbortController()
    Promise.all([
      fetchActivity({ signal: controller.signal, friendsOnly }),
      fetchSocial({ signal: controller.signal }),
      fetchFriends({ signal: controller.signal }),
    ])
      .then(([activity, socialStatus, friendData]) => {
        setData(activity)
        setSocial(socialStatus)
        setFriends(Array.isArray(friendData?.friends) ? friendData.friends : [])
      })
      .catch((err: any) => {
        if (err.name !== 'AbortError') setError(err)
      })
    return () => controller.abort()
  }, [friendsOnly])

  useEffect(() => {
    const cleanup = reload()
    let source: EventSource | null | undefined
    let sseLive = false
    let timer = 0
    // Once the filter changes, an answer for the old filter must not land.
    let active = true
    let activityTimer = 0
    let presenceTimer = 0

    function refreshActivity() {
      fetchActivity({ friendsOnly })
        .then((next) => active && setData(next))
        .catch(() => {})
      fetchSocial()
        .then((next) => active && setSocial(next))
        .catch(() => {})
    }

    function refreshPresence() {
      fetchSocial()
        .then((next) => active && setSocial(next))
        .catch(() => {})
      fetchFriends()
        .then((friendData) => {
          if (active) setFriends(Array.isArray(friendData?.friends) ? friendData.friends : [])
        })
        .catch(() => {})
    }

    function pollFallback() {
      if (document.visibilityState === 'hidden') return
      refreshActivity()
    }

    function startSlowPoll() {
      window.clearInterval(timer)
      // SSE healthy: rare safety poll. SSE dead: 30s fallback.
      const ms = sseLive ? 120000 : 30000
      timer = window.setInterval(pollFallback, ms)
    }

    let sseTimer = 0

    function connectSse() {
      try {
        source = new EventSource('/api/activity/stream')
        source.addEventListener('hello', () => {
          sseLive = true
          startSlowPoll()
        })
        // A burst of events becomes one refresh of each kind.
        source.addEventListener('activity', () => {
          sseLive = true
          window.clearTimeout(activityTimer)
          activityTimer = window.setTimeout(refreshActivity, 400)
        })
        source.addEventListener('presence', () => {
          sseLive = true
          window.clearTimeout(presenceTimer)
          presenceTimer = window.setTimeout(refreshPresence, 400)
        })
        source.onerror = () => {
          sseLive = false
          startSlowPoll()
        }
      } catch {
        source = null
        sseLive = false
      }
    }

    // Poll first; defer SSE so initial Activity fetches aren't racing the stream.
    startSlowPoll()
    sseTimer = window.setTimeout(connectSse, 500)
    return () => {
      active = false
      cleanup?.()
      window.clearInterval(timer)
      window.clearTimeout(sseTimer)
      window.clearTimeout(activityTimer)
      window.clearTimeout(presenceTimer)
      source?.close()
    }
  }, [friendsOnly, reload])

  async function requestFriend(event: any) {
    event.preventDefault()
    const username = friendName.trim()
    if (!username) return
    setFriendMsg(null)
    try {
      const body = await apiRequestFriend(username)
      setFriendName('')
      if (body.existing) {
        setFriendMsg('Already connected or pending')
      } else if (body.sent) {
        setFriendMsg('Friend request sent')
      } else {
        setFriendMsg(body.message || 'If that username exists, a friend request was sent.')
      }
      const friendData = await fetchFriends()
      setFriends(Array.isArray(friendData?.friends) ? friendData.friends : [])
    } catch (err: any) {
      setFriendMsg(err.message || 'Friend request failed')
    }
  }

  async function acceptFriend(id: any) {
    await apiAcceptFriend(id)
    const friendData = await fetchFriends()
    setFriends(Array.isArray(friendData?.friends) ? friendData.friends : [])
  }

  async function rejectFriend(id: any) {
    await apiRejectFriend(id)
    const friendData = await fetchFriends()
    setFriends(Array.isArray(friendData?.friends) ? friendData.friends : [])
  }

  async function removeFriend(id: any) {
    await apiRemoveFriend(id)
    const friendData = await fetchFriends()
    setFriends(Array.isArray(friendData?.friends) ? friendData.friends : [])
  }

  const feed = Boolean(data && !data.restricted && !error)

  return (
    <>
      {useNewChrome ? (
        <ContextBar
          views={ACTIVITY_VIEWS}
          activeView={friendsOnly ? 'friends' : 'all'}
          onSelectView={(id: any) => setFriendsOnly(id === 'friends')}
        />
      ) : null}
      <div className="od-more-page">
        {useNewChrome ? null : (
          <>
            <div className="od-page-header">
              <h1>Activity</h1>
            </div>
            <p className="od-more-page__lede">
              Friends, presence, and who’s playing — social hangout is on by default for the
              household.
            </p>
            <label className="od-more-page__lede">
              <input
                type="checkbox"
                checked={friendsOnly}
                onChange={(event) => setFriendsOnly(event.target.checked)}
              />{' '}
              Friends only feed
            </label>
          </>
        )}

        {social?.community_chat_url ? (
          <p>
            <a
              className="od-btn"
              href={social.community_chat_url}
              target="_blank"
              rel="noopener noreferrer"
              title={social.community_chat_url}
            >
              {social.community_chat_label || 'Open community'}
            </a>
          </p>
        ) : null}

        {error ? (
          <PageStatus
            error={error}
            errorMessage="Unable to load activity."
            onRetry={reload}
            retryLabel="Retry"
          />
        ) : !data ? (
          <PageStatus loading loadingMessage="Loading activity…" />
        ) : data.restricted ? (
          <p>Activity feed is limited for this account.</p>
        ) : null}

        <MemberBoard
          id="activity"
          label="Activity"
          labels={PANEL_LABELS}
          layout={defaultLayout}
          panels={{
            playing: feed && (
              <section>
                <h2>Now playing</h2>
                {(data.now_playing || []).length === 0 ? (
                  <PageStatus emptyMessage="Nobody is playing right now." />
                ) : (
                  <ul>
                    {data.now_playing.map((row: any) => (
                      <li key={`np-${row.session_id}`}>
                        {row.user_id ? (
                          <Link to={`/members/${row.user_id}`}>
                            <strong>{row.user}</strong>
                          </Link>
                        ) : (
                          <strong>{row.user}</strong>
                        )}{' '}
                        — <Link to={`/game_details/${row.game_uuid}`}>{row.game_name}</Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ),
            friends: (
              <section>
                <h2>Friends</h2>
                <form className="od-updates__search-form od-field-row" onSubmit={requestFriend}>
                  <label>
                    Add by username
                    <input
                      value={friendName}
                      onChange={(e) => setFriendName(e.target.value)}
                      placeholder="household username"
                      autoComplete="off"
                    />
                  </label>
                  <Button type="submit">Request</Button>
                </form>
                {friendMsg ? <p role="status">{friendMsg}</p> : null}
                {friends.length === 0 ? (
                  <PageStatus emptyMessage="No friends yet — add someone by username." />
                ) : (
                  <ul>
                    {friends.map((row) => (
                      <li key={row.id}>
                        <Link to={`/members/${row.user?.id}`}>
                          <strong>{row.user?.name}</strong>
                        </Link>{' '}
                        — {row.status}
                        {row.user?.presence?.status
                          ? ` · ${presenceLabel(row.user.presence.status)}`
                          : ''}
                        {row.direction === 'incoming' && row.status === 'pending' ? (
                          <>
                            {' '}
                            <Button type="button" onClick={() => void acceptFriend(row.id)}>
                              Accept
                            </Button>{' '}
                            <Button type="button" onClick={() => void rejectFriend(row.id)}>
                              Decline
                            </Button>
                          </>
                        ) : null}
                        {row.status === 'accepted' ? (
                          <>
                            {' '}
                            <Button type="button" onClick={() => void removeFriend(row.id)}>
                              Unfriend
                            </Button>
                          </>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ),
            recent: feed && (
              <section>
                <h2>Recent</h2>
                <ul>
                  {(data.activity || []).map((row: any) => (
                    <li key={row.session_id}>
                      {row.user_id ? (
                        <Link to={`/members/${row.user_id}`}>
                          <strong>{row.user}</strong>
                        </Link>
                      ) : (
                        <strong>{row.user}</strong>
                      )}{' '}
                      played <Link to={`/game_details/${row.game_uuid}`}>{row.game_name}</Link>
                      {row.is_playing ? ' (live)' : ''}
                    </li>
                  ))}
                </ul>
              </section>
            ),
            voice: <VoiceLobby room={params.get('room') || ''} />,
          }}
        />
      </div>
    </>
  )
}
