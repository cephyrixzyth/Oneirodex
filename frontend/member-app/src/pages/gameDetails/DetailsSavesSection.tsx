import { useState } from 'react'
import { supportsWebRetroSaves } from '../../api/saves'
import { SaveConvertPanel } from '../../components/SaveConvertPanel'
import { SavedStatesPanel } from '../../components/SavedStatesPanel'
import { SaveTimelinePanel } from '../../components/SaveTimelinePanel'

/** Browser states, then every kept save. The states reload when the timeline moves them. */
export function DetailsSavesSection({
  gameUuid,
  playHref,
  platform,
}: {
  gameUuid: string
  playHref: string | null
  platform?: string
}) {
  const [changes, setChanges] = useState(0)
  const [kept, setKept] = useState(0)
  return (
    <>
      <SavedStatesPanel
        key={changes}
        gameUuid={gameUuid}
        playHref={supportsWebRetroSaves(playHref) ? playHref : null}
      />
      <SaveTimelinePanel
        key={`timeline-${kept}`}
        gameUuid={gameUuid}
        onChanged={() => setChanges((n) => n + 1)}
      />
      <SaveConvertPanel
        gameUuid={gameUuid}
        platform={platform}
        onChanged={() => {
          setChanges((n) => n + 1)
          setKept((n) => n + 1)
        }}
      />
    </>
  )
}
