import { useEffect, useState, type FormEvent } from 'react'
import { Button, confirmAction } from '@oneirodex/ui'
import {
  clearControllerProfile,
  getControllerProfile,
  saveControllerProfile,
  type ControllerProfileResponse,
} from '../api/controllerProfile'
import { PageStatus } from './PageStatus'
import { showToast } from '../utils/toast'
import './ControllerProfilePanel.css'

const LABELS: Record<string, string> = {
  a: 'A / Cross',
  b: 'B / Circle',
  x: 'X / Square',
  y: 'Y / Triangle',
  back: 'Back / Select',
  start: 'Start',
  lb: 'Left bumper',
  rb: 'Right bumper',
  lt: 'Left trigger',
  rt: 'Right trigger',
  ls: 'Left stick click',
  rs: 'Right stick click',
  dpad_up: 'D-pad up',
  dpad_down: 'D-pad down',
  dpad_left: 'D-pad left',
  dpad_right: 'D-pad right',
  ls_up: 'Left stick up',
  ls_down: 'Left stick down',
  ls_left: 'Left stick left',
  ls_right: 'Left stick right',
  rs_up: 'Right stick up',
  rs_down: 'Right stick down',
  rs_left: 'Right stick left',
  rs_right: 'Right stick right',
}

/** One-click starting points; members change any row after. */
export const PRESETS: Record<string, Record<string, string>> = {
  'Arrows and Z/X': {
    dpad_up: 'Up',
    dpad_down: 'Down',
    dpad_left: 'Left',
    dpad_right: 'Right',
    ls_up: 'Up',
    ls_down: 'Down',
    ls_left: 'Left',
    ls_right: 'Right',
    a: 'Z',
    b: 'X',
    x: 'A',
    y: 'S',
    start: 'Enter',
    back: 'Escape',
  },
  'WASD and Space': {
    ls_up: 'W',
    ls_down: 'S',
    ls_left: 'A',
    ls_right: 'D',
    dpad_up: 'Up',
    dpad_down: 'Down',
    dpad_left: 'Left',
    dpad_right: 'Right',
    a: 'Space',
    b: 'Ctrl',
    x: 'E',
    y: 'Q',
    lb: 'Shift',
    start: 'Escape',
    back: 'Tab',
  },
}

/**
 * INSP-25: map a controller to keyboard keys for a PC game without pad
 * support. The desktop companion loads it through AntiMicroX while the game
 * runs, on any computer this member signs in on.
 */
export function ControllerProfilePanel({ gameUuid }: { gameUuid: string }) {
  const [data, setData] = useState<ControllerProfileResponse | null>(null)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let live = true
    getControllerProfile(gameUuid)
      .then((res) => {
        if (!live) return
        setData(res)
        setDraft(res.profile?.mapping ?? {})
      })
      .catch((err) => live && setError(err))
    return () => {
      live = false
    }
  }, [gameUuid])

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      const res = await saveControllerProfile(gameUuid, draft)
      setDraft(res.profile?.mapping ?? {})
      showToast(res.profile ? 'Controller layout saved' : 'Controller layout cleared', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not save the layout', 'error')
    } finally {
      setBusy(false)
    }
  }

  async function clear() {
    const confirmed = await confirmAction({
      title: 'Clear this controller layout?',
      body: 'Every button goes back to not mapped, on every computer you use.',
      confirmLabel: 'Clear layout',
    })
    if (!confirmed) return
    setBusy(true)
    try {
      await clearControllerProfile(gameUuid)
      setDraft({})
      showToast('Controller layout cleared', 'success')
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not clear the layout', 'error')
    } finally {
      setBusy(false)
    }
  }

  if (!data) return <PageStatus loading={!error} error={error} />

  return (
    <form className="od-pad-profile" onSubmit={save}>
      <p className="od-details-page__muted">
        For games without controller support. The desktop companion loads this layout in{' '}
        <a href="https://github.com/AntiMicroX/antimicrox" target="_blank" rel="noreferrer">
          AntiMicroX
        </a>{' '}
        when you press Play, on every computer you use. Install AntiMicroX once on each computer.
      </p>
      <div className="od-pad-profile__presets">
        {Object.keys(PRESETS).map((name) => (
          <Button key={name} type="button" onClick={() => setDraft({ ...PRESETS[name] })}>
            Start from {name}
          </Button>
        ))}
      </div>
      <div className="od-pad-profile__grid">
        {data.controls.map((control) => (
          <label key={control} className="od-pad-profile__row">
            <span>{LABELS[control] ?? control}</span>
            <select
              value={draft[control] ?? ''}
              onChange={(event) =>
                setDraft((current) => {
                  const next = { ...current }
                  if (event.target.value) next[control] = event.target.value
                  else delete next[control]
                  return next
                })
              }
            >
              <option value="">Not mapped</option>
              {data.keys.map((key) => (
                <option key={key} value={key}>
                  {key}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="od-pad-profile__actions">
        <Button type="submit" variant="primary" disabled={busy}>
          Save layout
        </Button>
        <Button type="button" onClick={() => void clear()} disabled={busy}>
          Clear
        </Button>
      </div>
    </form>
  )
}
