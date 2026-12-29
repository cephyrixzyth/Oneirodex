import type { ArcadeSettings } from './settings'
import { RANGES } from './settings'

interface Props {
  settings: ArcadeSettings
  onChange: (change: Partial<ArcadeSettings>) => void
}

const percent = (value: number) => `${Math.round(value * 100)}%`
const signed = (value: number) => `${value > 0 ? '+' : ''}${Math.round(value * 100)} cm`

function Slider({
  label,
  name,
  settings,
  onChange,
  show,
}: Props & { label: string; name: keyof typeof RANGES; show: (value: number) => string }) {
  return (
    <label>
      <span>
        {label} <output>{show(settings[name])}</output>
      </span>
      <input
        type="range"
        {...RANGES[name]}
        value={settings[name]}
        aria-valuetext={show(settings[name])}
        onChange={(event) => onChange({ [name]: Number(event.target.value) })}
      />
    </label>
  )
}

/** Comfort, sound and graphics. They apply at once, in the headset too. */
export function ArcadeSettingsPanel({ settings, onChange }: Props) {
  const both = { settings, onChange }
  return (
    <details className="od-arcade__settings">
      <summary>Comfort, sound, light guns and graphics</summary>
      <div className="od-arcade__settings-grid">
        <label>
          Moving in the headset
          <select
            value={settings.move}
            onChange={(event) => onChange({ move: event.target.value as ArcadeSettings['move'] })}
          >
            <option value="walk">Walk with the stick</option>
            <option value="teleport">Teleport</option>
          </select>
        </label>
        <Slider {...both} name="walkSpeed" label="Walking speed" show={(value) => `${value} m/s`} />
        <label>
          Turning in the headset
          <select
            value={settings.turn}
            onChange={(event) => onChange({ turn: event.target.value as ArcadeSettings['turn'] })}
          >
            <option value="snap">In steps</option>
            <option value="smooth">Smoothly</option>
          </select>
        </label>
        {settings.turn === 'snap' ? (
          <Slider {...both} name="snapAngle" label="Turn step" show={(value) => `${value}°`} />
        ) : (
          <Slider
            {...both}
            name="turnSpeed"
            label="Turning speed"
            show={(value) => `${value}°/s`}
          />
        )}
        <Slider {...both} name="height" label="Eye height" show={signed} />
        <Slider {...both} name="scale" label="Player size" show={percent} />
        <Slider {...both} name="volume" label="Game sound" show={percent} />
        <Slider {...both} name="ambience" label="Room sound" show={percent} />
        <Slider {...both} name="music" label="Room music" show={percent} />
        <Slider {...both} name="voices" label="Voices of friends" show={percent} />
        <label>
          Light gun in
          <select
            value={settings.gunHands}
            onChange={(event) =>
              onChange({ gunHands: event.target.value as ArcadeSettings['gunHands'] })
            }
          >
            <option value="right">The right hand</option>
            <option value="left">The left hand</option>
            <option value="both">Both hands</option>
          </select>
        </label>
        <Slider
          {...both}
          name="gunAim"
          label="Gun points higher or lower"
          show={(value) => `${value > 0 ? '+' : ''}${value}°`}
        />
        <Slider {...both} name="gunKick" label="Gun recoil" show={percent} />
        <Slider {...both} name="vibration" label="Controllers shake" show={percent} />
        <label>
          Graphics
          <select
            value={settings.quality}
            onChange={(event) =>
              onChange({ quality: event.target.value as ArcadeSettings['quality'] })
            }
          >
            <option value="auto">Automatic</option>
            <option value="low">Low, for a steady picture</option>
            <option value="standard">Standard</option>
            <option value="high">High</option>
          </select>
        </label>
        <label className="od-arcade__check">
          <input
            type="checkbox"
            checked={settings.seated}
            onChange={(event) => onChange({ seated: event.target.checked })}
          />
          I play sitting down
        </label>
        <label className="od-arcade__check">
          <input
            type="checkbox"
            checked={settings.freeSeat}
            onChange={(event) => onChange({ freeSeat: event.target.checked })}
          />
          Friends may be player two in my game without asking
        </label>
        <label className="od-arcade__check">
          <input
            type="checkbox"
            checked={settings.gunDot}
            onChange={(event) => onChange({ gunDot: event.target.checked })}
          />
          Show a dot where the light gun points
        </label>
        <label className="od-arcade__check">
          <input
            type="checkbox"
            checked={settings.keepPlace}
            onChange={(event) => onChange({ keepPlace: event.target.checked })}
          />
          Carry on where I left a game, with its high scores
        </label>
        <label className="od-arcade__check">
          <input
            type="checkbox"
            checked={settings.attract}
            onChange={(event) => onChange({ attract: event.target.checked })}
          />
          Machines nobody plays show clips and pictures
        </label>
        <label className="od-arcade__check">
          <input
            type="checkbox"
            checked={settings.attractSound}
            disabled={!settings.attract}
            onChange={(event) => onChange({ attractSound: event.target.checked })}
          />
          Let me hear the nearest one
        </label>
      </div>
    </details>
  )
}
