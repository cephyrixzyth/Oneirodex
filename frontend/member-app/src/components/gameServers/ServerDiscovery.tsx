import { useMemo, useState } from 'react'
import { Button } from '@oneirodex/ui'
import {
  discoverGameServers,
  type DiscoveredServer,
  type GameServer,
  type GameServerInput,
} from '../../api/gameServers'

/**
 * Admins: look for Source-style servers (A2S) on the household network and
 * add one with its address filled in. The server's own /24 is scanned unless
 * another private subnet is given.
 */
/** host:port of a saved address, without its scheme, path or letter case. */
export function serverAddress(connectString: string): string {
  return connectString
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#].*$/, '')
}

export function ServerDiscovery({
  existing = [],
  onAdd,
}: {
  /** Servers already on the list, so a found one is not added twice. */
  existing?: Pick<GameServer, 'connect_string'>[]
  onAdd: (input: GameServerInput) => void
}) {
  const added = useMemo(
    () => new Set(existing.map((server) => serverAddress(server.connect_string))),
    [existing],
  )
  const [subnet, setSubnet] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{
    subnet: string | null
    servers: DiscoveredServer[]
  } | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function scan() {
    setBusy(true)
    setError(null)
    try {
      setResult(await discoverGameServers(subnet.trim() || undefined))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="od-game-servers__discover" aria-label="Find servers on the network">
      <div className="od-game-servers__discover-row od-field-row">
        <label>
          Network to search (optional)
          <input
            value={subnet}
            placeholder="192.168.1.0/24"
            onChange={(event) => setSubnet(event.target.value)}
          />
        </label>
        <Button type="button" disabled={busy} onClick={() => void scan()}>
          {busy ? 'Searching…' : 'Find servers on the network'}
        </Button>
      </div>
      {error ? <p role="alert">{error}</p> : null}
      {result ? (
        result.servers.length === 0 ? (
          <p className="od-more-page__lede">
            No servers answered{result.subnet ? ` on ${result.subnet}` : ''}. This finds games that
            answer Steam server queries (Source games, Valheim, Rust, 7 Days to Die and others).
          </p>
        ) : (
          <ul className="od-game-servers__discovered">
            {result.servers.map((server) => (
              <li key={`${server.host}:${server.port}`}>
                <span>
                  <strong>{server.name || server.game}</strong> · {server.game} · {server.players}/
                  {server.max_players} · {server.host}:{server.port}
                  {server.password ? ' · password' : ''}
                </span>
                {added.has(serverAddress(`${server.host}:${server.port}`)) ? (
                  <span className="od-game-servers__added">Already added</span>
                ) : (
                  <Button
                    type="button"
                    onClick={() =>
                      onAdd({
                        display_name: server.name || server.game,
                        connect_string: `udp://${server.host}:${server.port}`,
                      })
                    }
                  >
                    Add
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )
      ) : null}
    </section>
  )
}
