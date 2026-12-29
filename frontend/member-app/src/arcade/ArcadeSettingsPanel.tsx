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

type Picks = {
  [K in keyof ArcadeSettings]: ArcadeSettings[K] extends string ? K : never
}[keyof ArcadeSettings]
function Pick<K extends Picks>({
  label,
  name,
  options,
  settings,
  onChange,
}: Props & { label: string; name: K; options: Record<ArcadeSettings[K], string> }) {
  return (
    <label>
      {label}
      <select value={settings[name]} onChange={(event) => onChange({ [name]: event.target.value })}>
        {Object.entries<string>(options).map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  )
}
type Checks = {
  [K in keyof ArcadeSettings]: ArcadeSettings[K] extends boolean ? K : never
}[keyof ArcadeSettings]
function Check({
  label,
  name,
  disabled,
  settings,
  onChange,
}: Props & { label: string; name: Checks; disabled?: boolean }) {
  return (
    <label className="od-arcade__check">
      <input
        type="checkbox"
        checked={settings[name]}
        disabled={disabled}
        onChange={(event) => onChange({ [name]: event.target.checked })}
      />
      {label}
    </label>
  )
}

/** Comfort, sound and graphics. They apply at once, in the headset too. */
export function ArcadeSettingsPanel({ settings, onChange }: Props) {
  const both = { settings, onChange }
  return (
    <details className="od-arcade__settings">
      <summary>Comfort, sound, guests, light guns and graphics</summary>
      <div className="od-arcade__settings-grid">
        <Pick
          {...both}
          name="move"
          label="Moving in the headset"
          options={{ walk: 'Walk with the stick', teleport: 'Teleport' }}
        />
        <Slider {...both} name="walkSpeed" label="Walking speed" show={(value) => `${value} m/s`} />
        <Pick
          {...both}
          name="turn"
          label="Turning in the headset"
          options={{ snap: 'In steps', smooth: 'Smoothly' }}
        />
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
        <Pick
          {...both}
          name="gunHands"
          label="Light gun in"
          options={{ right: 'The right hand', left: 'The left hand', both: 'Both hands' }}
        />
        <Slider
          {...both}
          name="gunAim"
          label="Gun points higher or lower"
          show={(value) => `${value > 0 ? '+' : ''}${value}°`}
        />
        <Slider {...both} name="gunKick" label="Gun recoil" show={percent} />
        <Slider {...both} name="vibration" label="Controllers shake" show={percent} />
        <Pick
          {...both}
          name="quality"
          label="Graphics"
          options={{
            auto: 'Automatic',
            low: 'Low, for a steady picture',
            standard: 'Standard',
            high: 'High',
          }}
        />
        <Check {...both} name="seated" label="I play sitting down" />
        <Check
          {...both}
          name="freeSeat"
          label="Friends may be player two in my game without asking"
        />
        <Check {...both} name="gunDot" label="Show a dot where the light gun points" />
        <Check
          {...both}
          name="keepPlace"
          label="Carry on where I left a game, with its high scores"
        />
        <Check {...both} name="attract" label="Machines nobody plays show clips and pictures" />
        <Check
          {...both}
          name="attractSound"
          label="Let me hear the nearest one"
          disabled={!settings.attract}
        />
        <Pick
          {...both}
          name="visitors"
          label="Other guests"
          options={{ none: 'Nobody', some: 'A few', many: 'It is busy' }}
        />
        <Pick
          {...both}
          name="outside"
          label="Outside the windows"
          options={{
            clock: 'The time it is',
            day: 'Always day',
            evening: 'Always evening',
            night: 'Always night',
          }}
        />
        <Pick
          {...both}
          name="season"
          label="Seasons"
          options={{
            north: 'North of the equator',
            south: 'South of the equator',
            off: 'No seasons',
          }}
        />
        <Check
          {...both}
          name="waitTurn"
          label="Guests finish their game before I play"
          disabled={settings.visitors === 'none'}
        />
        <Check {...both} name="festive" label="Decorate for holidays" />
        <Check {...both} name="surprises" label="Hide small surprises to find" />
        <Check {...both} name="doors" label="Glass doors between the rooms" />
      </div>
    </details>
  )
}
