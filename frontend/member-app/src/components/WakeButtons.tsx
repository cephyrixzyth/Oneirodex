import { useState } from 'react'
import { Button, useResource, useViewer } from '@oneirodex/ui'
import { fetchWakeDevices, WAKE_KEY, wakeAndWait, type WakeDevice } from '../api/devices'

/** Buttons to turn on what an admin listed. Nothing shows when that is nothing. */
export function WakeButtons() {
  const { isGuest } = useViewer()
  const { data } = useResource(WAKE_KEY, fetchWakeDevices, { enabled: !isGuest })
  const [said, setSaid] = useState<Record<string, string>>({})
  if (!data?.length) return null

  async function wake(device: WakeDevice) {
    const say = (text: string) => setSaid((current) => ({ ...current, [device.id]: text }))
    say(`Turning on ${device.name}…`)
    try {
      const on = await wakeAndWait(device)
      say(
        on === null
          ? `Sent to ${device.name}. It can take a minute.`
          : on
            ? `${device.name} is on.`
            : `${device.name} has not answered. Check that it may be woken over the network.`,
      )
    } catch (error: unknown) {
      say(error instanceof Error ? error.message : `${device.name} could not be woken.`)
    }
  }

  return (
    <section className="od-systems-group" aria-labelledby="wake-heading">
      <h2 id="wake-heading" className="od-systems-group__title">
        Turn on
      </h2>
      <div className="od-thing-actions">
        {data.map((device) => (
          <Button key={device.id} type="button" onClick={() => void wake(device)}>
            {device.name}
          </Button>
        ))}
      </div>
      <div role="status">
        {data.map((device) =>
          said[device.id] ? (
            <p key={device.id} className="od-household__quiet">
              {said[device.id]}
            </p>
          ) : null,
        )}
      </div>
    </section>
  )
}
