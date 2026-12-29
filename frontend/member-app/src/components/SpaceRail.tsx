import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@oneirodex/ui'
import { PageStatus } from './PageStatus'
import { fetchChatSpaces, joinChatSpace } from '../api/chat'

/**
 * Space rail — the spaces ("servers") a member belongs to, each expanding into
 * its text and voice channels (W23-SOCIAL-3).
 *
 * Voice rooms come from the server (`channel.room`); the client never invents a
 * room name, because the token endpoint resolves rooms against real membership
 * and denies anything unrecognised.
 */
export function SpaceRail({
  activeChannelId = null,
  channels = [],
  onSpacesLoaded,
  onSelectTextChannel,
  onSelectVoiceChannel,
  onJoined,
}: LooseProps) {
  const [spaces, setSpaces] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [collapsed, setCollapsed] = useState<any>({})
  const [inviteToken, setInviteToken] = useState('')
  const [joinBusy, setJoinBusy] = useState(false)
  const [joinMsg, setJoinMsg] = useState('')
  const loadAbortRef = useRef<any>(null)

  const loadSpaces = useCallback(async () => {
    loadAbortRef.current?.abort()
    const controller = new AbortController()
    loadAbortRef.current = controller
    setLoading(true)
    setError('')
    try {
      const data = (await fetchChatSpaces({ signal: controller.signal })) ?? {}
      const loaded = Array.isArray(data.spaces) ? data.spaces : []
      setSpaces(loaded)
      onSpacesLoaded?.(
        new Set(
          loaded.flatMap((space: { channels?: { id: number }[] }) =>
            (space.channels || []).map((c) => c.id),
          ),
        ),
      )
    } catch (err: any) {
      if (err.name === 'AbortError') return
      setError(err.message || 'Could not load spaces')
      setSpaces([])
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [onSpacesLoaded])

  useEffect(() => {
    void loadSpaces()
    return () => loadAbortRef.current?.abort()
  }, [loadSpaces])

  async function redeemInvite(event: any) {
    event.preventDefault()
    const token = inviteToken.trim()
    if (!token) return
    setJoinBusy(true)
    setJoinMsg('')
    try {
      const data = await joinChatSpace(token)
      setInviteToken('')
      setJoinMsg(`Joined ${data.space?.name || 'space'}.`)
      await loadSpaces()
      onJoined?.(data.space)
    } catch (err: any) {
      setJoinMsg(err.message || 'Could not join')
    } finally {
      setJoinBusy(false)
    }
  }

  function toggleSpace(spaceId: any) {
    setCollapsed((prev: any) => ({ ...prev, [spaceId]: !prev[spaceId] }))
  }

  if (loading) {
    return (
      <div className="od-space-rail" aria-busy="true">
        <p className="od-space-rail__hint">Loading spaces…</p>
      </div>
    )
  }

  return (
    <nav className="od-space-rail" aria-label="Spaces">
      {error ? (
        <PageStatus
          error={error}
          onRetry={() => void loadSpaces()}
          retryLabel="Retry"
          className="od-space-rail__error"
        />
      ) : null}

      {!spaces.length && !error ? (
        <p className="od-space-rail__hint">
          No spaces yet. An admin can create one, or paste an invite below.
        </p>
      ) : null}

      <ul className="od-space-rail__list">
        {spaces.map((space) => {
          const isCollapsed = Boolean(collapsed[space.id])
          const textChannels = space.channels || []
          const voiceChannels = space.voice_channels || []
          return (
            <li key={space.id} className="od-space-rail__space">
              <button
                type="button"
                className="od-space-rail__space-head"
                aria-expanded={!isCollapsed}
                onClick={() => toggleSpace(space.id)}
              >
                <span className="od-space-rail__chevron" aria-hidden="true">
                  {isCollapsed ? '▸' : '▾'}
                </span>
                <span className="od-space-rail__space-name">{space.name}</span>
                {space.visibility === 'invite' ? (
                  <span className="od-space-rail__tag" title="Invite only">
                    invite
                  </span>
                ) : null}
              </button>

              {!isCollapsed ? (
                <div className="od-space-rail__body">
                  {textChannels.length ? (
                    <>
                      <p className="od-space-rail__group">Text</p>
                      <ul className="od-space-rail__channels">
                        {textChannels.map((channel: any) => {
                          // Unread and muted come from the room list, which is polled.
                          const room = channels.find((c: { id: number }) => c.id === channel.id)
                          return (
                            <li key={channel.id}>
                              <button
                                type="button"
                                className={`od-space-rail__channel${
                                  channel.id === activeChannelId ? ' is-active' : ''
                                }`}
                                aria-current={channel.id === activeChannelId ? 'true' : undefined}
                                onClick={() => onSelectTextChannel?.(channel, space)}
                              >
                                <span aria-hidden="true">#</span>{' '}
                                {String(channel.name || '').replace(/^#/, '')}
                                {room?.unread ? (
                                  <span
                                    className="od-chat-channel__unread"
                                    aria-label={`${room.unread} unread`}
                                  >
                                    {room.unread > 99 ? '99+' : room.unread}
                                  </span>
                                ) : null}
                                {room?.muted ? (
                                  <span className="od-chat-channel__muted">muted</span>
                                ) : null}
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    </>
                  ) : null}

                  {voiceChannels.length ? (
                    <>
                      <p className="od-space-rail__group">Voice</p>
                      <ul className="od-space-rail__channels">
                        {voiceChannels.map((channel: any) => (
                          <li key={channel.id}>
                            <button
                              type="button"
                              className="od-space-rail__channel od-space-rail__channel--voice"
                              onClick={() => onSelectVoiceChannel?.(channel, space)}
                            >
                              <span aria-hidden="true">🔊</span> {channel.name}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}

                  {!textChannels.length && !voiceChannels.length ? (
                    <p className="od-space-rail__hint">No channels in this space yet.</p>
                  ) : null}
                </div>
              ) : null}
            </li>
          )
        })}
      </ul>

      <form className="od-space-rail__join od-field-row" onSubmit={redeemInvite}>
        <label className="od-space-rail__join-label" htmlFor="od-space-invite">
          Join with invite
        </label>
        <input
          id="od-space-invite"
          type="text"
          value={inviteToken}
          onChange={(e) => setInviteToken(e.target.value)}
          placeholder="Paste invite code"
          autoComplete="off"
        />
        <Button type="submit" disabled={joinBusy || !inviteToken.trim()}>
          {joinBusy ? 'Joining…' : 'Join'}
        </Button>
        {joinMsg ? (
          <p className="od-space-rail__hint" role="status">
            {joinMsg}
          </p>
        ) : null}
      </form>
    </nav>
  )
}
