import { useState } from 'react'
import { supportsWebRetroSaves } from '../../api/saves'
import { SavedStatesPanel } from '../../components/SavedStatesPanel'
import { SaveTimelinePanel } from '../../components/SaveTimelinePanel'

/** Browser states, then every kept save. The states reload when the timeline moves them. */
export function DetailsSavesSection({
  gameUuid,
  playHref,
}: {
  gameUuid: string
  playHref: string | null
}) {
  const [changes, setChanges] = useState(0)
  return (
    <>
      <SavedStatesPanel
        key={changes}
        gameUuid={gameUuid}
        playHref={supportsWebRetroSaves(playHref) ? playHref : null}
      />
      <SaveTimelinePanel gameUuid={gameUuid} onChanged={() => setChanges((n) => n + 1)} />
    </>
  )
}
