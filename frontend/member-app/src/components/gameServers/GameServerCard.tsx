import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, confirmAction } from '@oneirodex/ui'
import {
  fetchGameServerPower,
  fetchGameServerStatus,
  powerGameServer,
  type GameServer,
  type GameServerHealth,
  type GameServerPower,
} from '../../api/gameServers'
import { showToast } from '../../utils/toast'

function healthLabel(health: GameServerHealth | null) {
  if (!health) return 'Checking…'
  if (health.reachable === true && typeof health.players === 'number') {
    const limit = health.max_players ? `/${health.max_players}` : ''
    return `Online · ${health.players}${limit} playing${health.map ? ` · ${health.map}` : ''}`
  }
  if (health.reachable === true) return 'Online'
  if (health.reachable === false) return health.error || 'Offline'
  return health.error || 'No health check'
}

function healthTone(health: GameServerHealth | null) {
  if (!health || health.reachable === null) return 'unknown'
  return health.reachable ? 'up' : 'down'
}

interface CardProps {
  server: GameServer
  canManage: boolean
  onEdit?: (server: GameServer) => void
  onDelete?: (server: GameServer) => void
}

/** One server: reachability for everyone, container power for admins (INSP-16). */
export function GameServerCard({ server, canManage, onEdit, onDelete }: CardProps) {
  const [health, setHealth] = useState<GameServerHealth | null>(null)
  const [power, setPower] = useState<GameServerPower | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    fetchGameServerStatus(server.uuid)
      .then((row) => live && setHealth(row))
      .catch(() => live && setHealth({ reachable: null, error: 'Status unavailable' }))
    if (canManage && server.container_id) {
      fetchGameServerPower(server.uuid)
        .then((row) => live && setPower(row))
        .catch(() => live && setPower(null))
    }
    return () => {
      live = false
    }
  }, [server.uuid, server.container_id, canManage])

  async function run(action: 'start' | 'stop' | 'restart') {
    if (action !== 'start') {
      // Stopping or restarting ends the session of anyone playing.
      const playing = typeof health?.players === 'number' ? health.players : 0
      const verb = action === 'stop' ? 'Stop' : 'Restart'
      const confirmed = await confirmAction({
        title: `${verb} ${server.display_name}?`,
        body:
          playing > 0
            ? `${playing} ${playing === 1 ? 'player is' : 'players are'} on it right now and will be disconnected.`
            : 'Anyone connected will be disconnected.',
        confirmLabel: `${verb} server`,
      })
      if (!confirmed) return
    }
    setBusy(true)
    try {
      const next = await powerGameServer(server.uuid, action)
      setPower(next)
      showToast(`${server.display_name}: ${next.state || action}`, 'success')
      setHealth(await fetchGameServerStatus(server.uuid).catch(() => null))
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not change the server', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function copyConnect() {
    try {
      await navigator.clipboard.writeText(server.connect_string)
      showToast('Address copied', 'success')
    } catch {
      showToast(server.connect_string)
    }
  }

  return (
    <li className="od-game-servers__card">
      <div className="od-game-servers__head">
        <strong>{server.display_name}</strong>
        <span className={`od-game-servers__health od-game-servers__health--${healthTone(health)}`}>
          {healthLabel(health)}
        </span>
      </div>
      <div className="od-game-servers__connect">
        <code>{server.connect_string}</code>
        <Button type="button" onClick={() => void copyConnect()}>
          Copy address
        </Button>
        {server.game_uuid ? <Link to={`/game_details/${server.game_uuid}`}>Game page</Link> : null}
      </div>
      {server.invite_note ? <p className="od-game-servers__note">{server.invite_note}</p> : null}
      {canManage ? (
        <div className="od-game-servers__admin">
          {power?.available && server.container_id ? (
            <>
              <span className="od-game-servers__state">
                {server.container_id.startsWith('panel:') ? 'Panel server' : 'Container'}{' '}
                {server.container_id.replace(/^panel:/, '')}:{' '}
                {power.state || power.error || 'unknown'}
              </span>
              <Button
                type="button"
                disabled={busy || power.running === true}
                onClick={() => void run('start')}
              >
                Start
              </Button>
              <Button
                type="button"
                disabled={busy || power.running === false}
                onClick={() => void run('stop')}
              >
                Stop
              </Button>
              <Button type="button" disabled={busy} onClick={() => void run('restart')}>
                Restart
              </Button>
            </>
          ) : server.container_id ? (
            <span className="od-game-servers__state">
              {server.container_id.startsWith('panel:')
                ? 'Set GAME_SERVER_PANEL_URL and GAME_SERVER_PANEL_KEY to start and stop this server from here.'
                : 'Set GAME_SERVER_DOCKER_HOST to start and stop this container from here.'}
            </span>
          ) : null}
          <Button type="button" disabled={busy} onClick={() => onEdit?.(server)}>
            Edit
          </Button>
          <Button type="button" disabled={busy} onClick={() => onDelete?.(server)}>
            Remove
          </Button>
        </div>
      ) : null}
    </li>
  )
}
