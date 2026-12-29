import { useState } from 'react'
import type { ArcadeGame } from '../api/arcade'
import { gunFor, GUNS, rememberGun } from './guns/kinds'
import { isHouse } from './houseGames'

/** Which light gun is plugged in for a game, where its system had any. */
export function GunPicker({ game, onChange }: { game: ArcadeGame; onChange: () => void }) {
  const [, redraw] = useState(0)
  const kinds = GUNS[game.platform]
  if (!kinds || isHouse(game.uuid)) return null
  return (
    <label>
      Light gun{' '}
      <select
        value={gunFor(game)}
        onChange={(event) => {
          rememberGun(game.uuid, event.target.value)
          redraw((count) => count + 1)
          onChange()
        }}
      >
        <option value="">None</option>
        {kinds.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  )
}
