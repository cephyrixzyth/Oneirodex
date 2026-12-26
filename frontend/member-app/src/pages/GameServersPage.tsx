import { useState } from 'react'
import { Button, confirmAction, useResource } from '@oneirodex/ui'
import {
  createGameServer,
  deleteGameServer,
  fetchGameServerAcl,
  listGameServers,
  updateGameServer,
  type GameServer,
  type GameServerInput,
} from '../api/gameServers'
import { PageStatus } from '../components/PageStatus'
import { GameServerCard } from '../components/gameServers/GameServerCard'
import { GameServerForm } from '../components/gameServers/GameServerForm'
import { ServerDiscovery } from '../components/gameServers/ServerDiscovery'
import { showToast } from '../utils/toast'
import './GameServersPage.css'

/** Household game servers: who is up, how to join, and admin power controls (INSP-16). */
export function GameServersPage() {
  const { data, loading, error, reload } = useResource(['game-servers'], async ({ signal }) => {
    const [servers, acl] = await Promise.all([
      listGameServers({ signal }),
      fetchGameServerAcl({ signal }).catch(() => ({ can_manage: false })),
    ])
    return { servers, canManage: acl.can_manage }
  })
  const [editing, setEditing] = useState<GameServer | 'new' | null>(null)
  const [prefill, setPrefill] = useState<GameServerInput | null>(null)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<unknown>(null)

  async function save(input: GameServerInput) {
    setBusy(true)
    setSaveError(null)
    const body = { ...input, game_uuid: input.game_uuid?.trim() || null }
    try {
      if (editing === 'new') await createGameServer(body)
      else if (editing) await updateGameServer(editing.uuid, body)
      setEditing(null)
      setPrefill(null)
      showToast('Server saved')
      reload()
    } catch (err) {
      setSaveError(err)
    } finally {
      setBusy(false)
    }
  }

  async function remove(server: GameServer) {
    const confirmed = await confirmAction({
      title: `Remove ${server.display_name}?`,
      body: 'It leaves this list for everyone. The server itself keeps running.',
      confirmLabel: 'Remove server',
    })
    if (!confirmed) return
    setBusy(true)
    try {
      await deleteGameServer(server.uuid)
      showToast(`${server.display_name} removed`)
      reload()
    } catch (err) {
      setSaveError(err)
    } finally {
      setBusy(false)
    }
  }

  const servers = data?.servers || []
  const canManage = Boolean(data?.canManage)

  return (
    <div className="od-more-page od-game-servers">
      <div className="od-page-header od-game-servers__header">
        <div>
          <h1>Game servers</h1>
          <p className="od-more-page__lede">
            Servers the household runs: whether each is up, and how to join.
          </p>
        </div>
        {canManage && editing === null ? (
          <Button type="button" onClick={() => setEditing('new')}>
            Add server
          </Button>
        ) : null}
      </div>
      <PageStatus
        loading={loading}
        error={error || saveError}
        errorMessage="Unable to load game servers."
        onRetry={reload}
      />
      {canManage && editing === null ? (
        <ServerDiscovery
          existing={servers}
          onAdd={(input) => {
            setPrefill(input)
            setEditing('new')
          }}
        />
      ) : null}
      {editing !== null ? (
        <GameServerForm
          initial={editing === 'new' ? null : editing}
          prefill={editing === 'new' ? prefill : null}
          busy={busy}
          onSave={(input) => void save(input)}
          onCancel={() => {
            setEditing(null)
            setPrefill(null)
          }}
        />
      ) : null}
      {data && servers.length === 0 ? (
        <p className="od-more-page__lede">
          {canManage
            ? 'No servers yet. Add one with its address, and a Docker container name if you want to start and stop it here.'
            : 'No household servers have been added yet.'}
        </p>
      ) : null}
      <ul className="od-game-servers__list">
        {servers.map((server) => (
          <GameServerCard
            key={server.uuid}
            server={server}
            canManage={canManage}
            onEdit={(row) => setEditing(row)}
            onDelete={(row) => void remove(row)}
          />
        ))}
      </ul>
    </div>
  )
}
