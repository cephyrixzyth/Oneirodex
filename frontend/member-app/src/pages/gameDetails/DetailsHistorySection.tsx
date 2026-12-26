import { useState } from 'react'
import { GameHistoryPanel } from '../../components/GameHistoryPanel'
import { PlayLogPanel } from '../../components/PlayLogPanel'

/** The play timer above the game's timeline, which reloads after a logged session. */
export function DetailsHistorySection({ game }: { game: { uuid: string; name: string } }) {
  const [tick, setTick] = useState(0)
  return (
    <>
      <PlayLogPanel
        key={game.uuid}
        gameUuid={game.uuid}
        gameName={game.name}
        onLogged={() => setTick((n) => n + 1)}
      />
      <GameHistoryPanel key={tick} gameUuid={game.uuid} />
    </>
  )
}
