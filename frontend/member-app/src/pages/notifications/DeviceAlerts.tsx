import { Button, useResource } from '@oneirodex/ui'
import { testPush } from '../../api/household'
import { PageStatus } from '../../components/PageStatus'
import { showToast } from '../../utils/toast'
import { useAction } from '../household/useAction'
import { alertsBlocked, loadAlerts, turnOff, turnOn } from './deviceAlerts'

/** Alerts on this phone or computer, also while the app is closed. */
export function DeviceAlerts() {
  const { data, loading, error, reload } = useResource(['push-devices'], loadAlerts)
  const { busy, failure, run } = useAction(reload)
  const blocked = alertsBlocked()
  const others = data?.devices.filter((device) => device.id !== data.here?.id) ?? []

  return (
    <div className="od-notifications__devices">
      <h3 className="od-notifications__section-title">Alerts on this device</h3>
      <p className="od-notifications__pref-note">
        Shows new notifications even while Oneirodex is closed. They travel, encrypted, through the
        service your browser uses for alerts. Signing out turns them off here.
      </p>
      <PageStatus inline loading={loading} error={failure ?? error} />
      {blocked ? <p>{blocked}</p> : null}
      {data && !blocked ? (
        <div className="od-notifications__inbox-actions">
          {data.here ? (
            <>
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  void run(testPush).then((sent) => sent && showToast('Alert sent', 'success'))
                }
              >
                Send a test
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void run(() => turnOff(data.here!.id, true))}
              >
                Turn off
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="primary"
              disabled={busy}
              onClick={() => void run(() => turnOn(data.public_key))}
            >
              Turn on
            </Button>
          )}
        </div>
      ) : null}
      {others.length ? (
        <ul className="od-notifications__pref-list" aria-label="Other devices with alerts on">
          {others.map((device) => (
            <li key={device.id}>
              {device.device}{' '}
              <Button
                size="sm"
                aria-label={`Turn off alerts on ${device.device}`}
                disabled={busy}
                onClick={() => void run(() => turnOff(device.id, false))}
              >
                Turn off
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
