import { CheatsPanel } from '../../components/CheatsPanel'
import { PcCheatsPanel } from '../../components/PcCheatsPanel'
import { showsRetroarchCheats } from '../../utils/detailsMedia'
import type { DetailsGame } from './detailsTypes'

/** RetroArch cheats or the PC kind. Both show themselves only where they apply. */
export function DetailsCheatsSection({
  game,
  playHref,
}: {
  game: DetailsGame
  playHref: string | null
}) {
  return (
    <>
      {showsRetroarchCheats(game) ? (
        <CheatsPanel gameUuid={game.uuid} playHref={playHref} cheatSurface={game.cheat_surface} />
      ) : null}
      <PcCheatsPanel
        gameUuid={game.uuid}
        cheatSurface={game.cheat_surface}
        canEdit={Boolean(game.can_edit)}
      />
    </>
  )
}
