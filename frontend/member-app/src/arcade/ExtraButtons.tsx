import { Button, useViewer } from '@oneirodex/ui'
import type { ArcadeCabinet } from '../api/arcade'
import type { Arcade, ArcadeView } from './arcadeScene'
import { forRealRoom } from './useArcadeExtras'

/** The flashlight, the camera, and the way into somebody's own room. */
export function ExtraButtons({
  arcade,
  view,
  cabinets,
  ar,
  onProblem,
}: {
  arcade: () => Arcade | null
  view: ArcadeView
  cabinets: ArcadeCabinet[]
  ar: boolean
  onProblem: (text: string) => void
}) {
  const { isGuest } = useViewer()
  const chosen = forRealRoom(cabinets, view.at)
  return (
    <>
      <Button aria-pressed={view.light} onClick={() => arcade()?.torch()}>
        Flashlight
      </Button>
      {isGuest ? null : <Button onClick={() => void arcade()?.photo()}>Take a photo</Button>}
      {ar && !view.inVr ? (
        <Button
          disabled={!chosen.length}
          onClick={() => {
            onProblem('')
            arcade()
              ?.enterAr(chosen)
              .catch(() =>
                onProblem(
                  'Your room could not be shown. Check the headset and the browser permission, then try again.',
                ),
              )
          }}
        >
          Put {chosen.length > 1 ? `${chosen.length} cabinets` : 'a cabinet'} in my real room
        </Button>
      ) : null}
    </>
  )
}
