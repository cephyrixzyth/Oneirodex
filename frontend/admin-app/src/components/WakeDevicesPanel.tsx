import { useEffect, useState, type FormEvent } from 'react'
import { Button, PageStatus } from '@oneirodex/ui'
import { getJson, postJson } from '../api/adminApi'
import { errorText } from '../utils/errorText'
import { CollapsibleAdminCard } from './CollapsibleAdminCard'

interface Device {
  id?: string
  name: string
  kind: 'packet' | 'mqtt'
  children: boolean
  mac?: string
  broadcast?: string
  topic?: string
  message?: string
  host?: string
  port?: number | string
}

interface Answer {
  devices: Device[]
  mqtt_ready: boolean
}

const EMPTY: Device = { name: '', kind: 'packet', children: false }

/** System › Server: the PC and the TV members may turn on. */
export function WakeDevicesPanel() {
  const [devices, setDevices] = useState<Device[] | null>(null)
  const [mqttReady, setMqttReady] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const take = (answer: Answer) => {
    setDevices(answer.devices)
    setMqttReady(answer.mqtt_ready)
  }

  useEffect(() => {
    getJson('/api/admin/wake-devices')
      .then(take)
      .catch((cause) => setError(errorText(cause) || 'Could not load the devices.'))
  }, [])

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      take((await postJson('/api/admin/wake-devices', { devices })) as Answer)
      setMessage('Saved. Members find the buttons under Ways to play and in Big Picture.')
    } catch (cause) {
      setError(errorText(cause) || 'Could not save the devices.')
    } finally {
      setBusy(false)
    }
  }

  const change = (at: number, part: Partial<Device>) =>
    setDevices((rows) => rows && rows.map((row, i) => (i === at ? { ...row, ...part } : row)))

  const field = (
    at: number,
    key: 'name' | 'mac' | 'broadcast' | 'topic' | 'message' | 'host' | 'port',
    label: string,
    placeholder = '',
  ) => (
    <label className="od-admin-field">
      {label}
      <input
        className="od-admin-input"
        type="text"
        placeholder={placeholder}
        value={devices?.[at]?.[key] ?? ''}
        onChange={(event) => change(at, { [key]: event.target.value })}
      />
    </label>
  )

  return (
    <CollapsibleAdminCard title="Wake devices">
      <p className="od-admin-muted">
        Members can turn on what you list here, such as the gaming PC or the TV. They see only the
        name.
      </p>
      <PageStatus error={error || null} loading={!devices && !error} loadingMessage="Loading…" />
      {devices ? (
        <form className="od-admin-form" onSubmit={(event) => void save(event)}>
          {devices.map((device, at) => (
            <fieldset key={device.id ?? `new-${at}`} className="od-admin-form">
              <legend>{device.name || 'New device'}</legend>
              {field(at, 'name', 'Name', 'Gaming PC')}
              <label className="od-admin-field">
                How it is turned on
                <select
                  className="od-admin-input"
                  value={device.kind}
                  onChange={(event) => change(at, { kind: event.target.value as Device['kind'] })}
                >
                  <option value="packet">Wake-on-LAN packet</option>
                  <option value="mqtt">A message to Home Assistant</option>
                </select>
              </label>
              {device.kind === 'packet' ? (
                <>
                  {field(at, 'mac', 'MAC address', '1C:69:7A:00:11:22')}
                  {field(at, 'broadcast', 'Broadcast address of your network', '192.168.1.255')}
                </>
              ) : (
                <>
                  {field(at, 'topic', 'Topic', 'oneirodex/tv')}
                  {field(at, 'message', 'Message', 'ON')}
                  {mqttReady ? null : (
                    <p className="od-admin-hint">
                      This uses the broker under Home Assistant, which is not set up yet.
                    </p>
                  )}
                </>
              )}
              {field(at, 'host', 'Its IP address, to see if it is on (optional)', '192.168.1.40')}
              {device.host ? field(at, 'port', 'A port that answers when it is on', '47989') : null}
              <label className="od-admin-field">
                <input
                  type="checkbox"
                  checked={device.children}
                  onChange={(event) => change(at, { children: event.target.checked })}
                />{' '}
                Child accounts may turn it on
              </label>
              <Button
                type="button"
                size="sm"
                onClick={() => setDevices(devices.filter((_, i) => i !== at))}
              >
                Remove {device.name || 'this device'}
              </Button>
            </fieldset>
          ))}
          <Button type="button" onClick={() => setDevices([...devices, { ...EMPTY }])}>
            Add a device
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save devices'}
          </Button>
        </form>
      ) : null}
      {message ? (
        <PageStatus announcement="status" className="od-admin-muted">
          {message}
        </PageStatus>
      ) : null}
    </CollapsibleAdminCard>
  )
}
