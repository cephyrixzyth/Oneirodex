import { tagCodeHref } from '../../api/copies'
import type { ShelfCopy } from '../../api/shelf'
import { copyParts } from '../../components/thingLabels'

/** The shelf as cards to print and cut out, each with a code that opens the game if you like. */
export function ShelfCards({ copies, codes }: { copies: ShelfCopy[]; codes: boolean }) {
  return (
    <ul className="od-shelf-cards">
      {copies.map((copy) => (
        <li key={copy.id}>
          {copy.cover_url ? (
            <img className="od-shelf-cards__cover" src={copy.cover_url} alt="" />
          ) : null}
          <div>
            <strong>{copy.game_name}</strong>
            {copy.system ? <span>{copy.system}</span> : null}
            <span>{copyParts(copy).join(', ')}</span>
          </div>
          {codes && copy.game_uuid ? (
            <img
              className="od-shelf-cards__code"
              src={tagCodeHref(copy.game_uuid, false)}
              alt={`Code that opens ${copy.game_name}`}
            />
          ) : null}
        </li>
      ))}
    </ul>
  )
}
