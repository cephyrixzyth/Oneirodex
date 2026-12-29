import { useMemo, useState } from 'react'
import { Button, useResource } from '@oneirodex/ui'
import {
  fetchAchievementFriends,
  type Achievement,
  type AchievementProgress,
} from '../api/achievements'
import { fetchNotebook, saveNotebook } from '../api/playing'
import { useAction } from '../pages/household/useAction'
import { PageStatus } from './PageStatus'

/** Below this the share of players says nothing. */
const FEW_PLAYERS = 20
const SHOWN = 12

const ORDERS = {
  set: { label: 'As in the game', compare: () => 0 },
  common: {
    label: 'Easiest first',
    compare: (a: Achievement, b: Achievement) => (b.awarded ?? 0) - (a.awarded ?? 0),
  },
  rare: {
    label: 'Rarest first',
    compare: (a: Achievement, b: Achievement) => (a.awarded ?? 0) - (b.awarded ?? 0),
  },
  points: {
    label: 'Most points first',
    compare: (a: Achievement, b: Achievement) => b.points - a.points,
  },
}

function shareText(awarded: number, players: number) {
  const share = (awarded / players) * 100
  return `${share >= 10 ? Math.round(share) : share.toFixed(1)}% of players`
}

/** The set as a to-do list: sorted by how rare each one is, pinned, and next to friends. */
export function AchievementList({ gameUuid, me }: { gameUuid: string; me: AchievementProgress }) {
  const [order, setOrder] = useState<keyof typeof ORDERS>('set')
  const [todo, setTodo] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const notes = useResource(['notebook', gameUuid], ({ signal }) =>
    fetchNotebook(gameUuid, { signal }),
  )
  const { data: compared } = useResource(['achievement-friends', gameUuid], ({ signal }) =>
    fetchAchievementFriends(gameUuid, { signal }),
  )
  const { busy, failure, run } = useAction(notes.reload)
  const pins = notes.data?.pins ?? []
  const friends = compared?.friends ?? []
  const players = me.players ?? 0

  const rows = useMemo(
    () => me.achievements.filter((row) => !todo || !row.earned).sort(ORDERS[order].compare),
    [me, order, todo],
  )
  const missable = me.achievements.filter((row) => row.missable && !row.earned).length
  const pinned = rows.filter((row) => pins.includes(row.id))
  const others = rows.filter((row) => !pins.includes(row.id))
  const visible = [...pinned, ...(showAll ? others : others.slice(0, SHOWN))]

  function togglePin(id: number) {
    const next = pins.includes(id) ? pins.filter((pin) => pin !== id) : [...pins, id]
    void run(() => saveNotebook(gameUuid, { pins: next }))
  }

  return (
    <>
      {missable ? (
        <p className="od-achievements__warning">
          {missable === 1 ? '1 achievement' : `${missable} achievements`} you do not have yet can be
          missed for good by playing on. Look for “Can be missed” before you go further.
        </p>
      ) : null}
      {friends.length ? (
        <p className="od-achievements__progress">
          Friends:{' '}
          {friends
            .map((friend) => `${friend.name} ${friend.earned} of ${friend.total}`)
            .join(' · ')}
        </p>
      ) : null}
      <div className="od-achievements__tools">
        <label>
          Order{' '}
          <select
            value={order}
            onChange={(event) => setOrder(event.target.value as keyof typeof ORDERS)}
          >
            {Object.entries(ORDERS).map(([id, { label }]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={todo}
            onChange={(event) => setTodo(event.target.checked)}
          />{' '}
          Only what is left
        </label>
      </div>
      <PageStatus inline error={failure} />
      <ul className="od-achievements__list">
        {visible.map((row) => {
          const isPinned = pins.includes(row.id)
          const has = friends.filter((friend) => friend.earned_ids.includes(row.id))
          return (
            <li
              key={row.id}
              className="od-achievements__row"
              data-earned={row.earned ? 'true' : 'false'}
              data-pinned={isPinned || undefined}
            >
              <img
                className="od-achievements__badge"
                src={row.badge_url}
                alt=""
                width={40}
                height={40}
                loading="lazy"
              />
              <span className="od-achievements__text">
                <strong className="od-achievements__title">{row.title}</strong>
                <span className="od-achievements__desc">{row.description}</span>
                <span className="od-achievements__facts">
                  {row.missable ? (
                    <span className="od-achievements__missable">Can be missed</span>
                  ) : null}
                  {row.awarded !== undefined && players >= FEW_PLAYERS ? (
                    <span>{shareText(row.awarded, players)}</span>
                  ) : null}
                  {has.length ? <span>{has.map(({ name }) => name).join(', ')} has it</span> : null}
                </span>
              </span>
              <span className="od-achievements__points">
                {row.points}
                <span className="visually-hidden"> points</span>
                {row.earned ? (
                  <span className="od-achievements__earned" title="Earned">
                    {' '}
                    ✓
                  </span>
                ) : null}
              </span>
              {notes.data && (isPinned || !row.earned) ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  aria-pressed={isPinned}
                  aria-label={`Pin ${row.title}`}
                  onClick={() => togglePin(row.id)}
                >
                  {isPinned ? 'Pinned' : 'Pin'}
                </Button>
              ) : null}
            </li>
          )
        })}
      </ul>
      {rows.length > visible.length ? (
        <Button type="button" variant="ghost" size="sm" onClick={() => setShowAll(true)}>
          Show all {rows.length}
        </Button>
      ) : null}
    </>
  )
}
