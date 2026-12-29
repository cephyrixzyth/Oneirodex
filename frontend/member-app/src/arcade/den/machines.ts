import * as THREE from 'three'
import type { ArcadeGame } from '../../api/arcade'
import { openCabinet, type CabinetPlayer } from '../cabinetPlayer'
import { createPacer } from '../pads'
import type { ArcadeSettings } from '../settings'

interface Machine {
  player: CabinetPlayer
  due: (elapsed: number) => number
  texture: THREE.CanvasTexture | null
  key: string
  /** Counts up with every machine switched on: a TV shows the newest. */
  since: number
  loud: number
  resting: boolean
}

/** Several consoles on at once. Only `most` of them run, the others keep their last picture. */
export function createMachines(settings: () => ArcadeSettings) {
  const running = new Map<string, Machine>()
  const closing = new Set<CabinetPlayer>()
  let count = 0

  function drop(id: string) {
    const machine = running.get(id)
    if (!machine) return
    running.delete(id)
    machine.texture?.dispose()
    closing.add(machine.player)
    void machine.player.close().finally(() => closing.delete(machine.player))
  }
  return {
    has: (id: string) => running.has(id),
    player: (id: string) => running.get(id)?.player || null,
    since: (id: string) => running.get(id)?.since || 0,
    start(id: string, game: ArcadeGame, core?: string, gun?: string) {
      drop(id)
      const { volume, keepPlace } = settings()
      running.set(id, {
        player: openCabinet(game, { volume, keepPlace, core, gun }),
        due: createPacer(),
        texture: null,
        key: '',
        since: ++count,
        loud: -1,
        resting: false,
      })
    },
    /** Shows a machine that runs at a friend's. */
    lend(id: string, player: CabinetPlayer) {
      drop(id)
      running.set(id, {
        player,
        due: createPacer(),
        texture: null,
        key: '',
        since: ++count,
        loud: -1,
        resting: false,
      })
    },
    drop,
    /** The picture of a machine, once it has one. */
    picture(id: string) {
      const machine = running.get(id)
      const canvas = machine?.player.canvas()
      if (!machine || !canvas?.width || machine.player.state() === 'loading') return null
      const key = `${canvas.width}x${canvas.height}`
      if (!machine.texture || machine.key !== key || machine.texture.image !== canvas) {
        machine.texture?.dispose()
        machine.texture = new THREE.CanvasTexture(canvas)
        machine.texture.colorSpace = THREE.SRGBColorSpace
        machine.texture.generateMipmaps = false
        machine.texture.minFilter = THREE.LinearFilter
        machine.key = key
      }
      return { texture: machine.texture, aspect: canvas.width / canvas.height, canvas }
    },
    /** `loud` says how loud each one is where the player stands, 0 to 1. */
    tick(
      time: number,
      elapsed: number,
      focus: string | null,
      most: number,
      loud: (id: string) => number,
    ) {
      closing.forEach((player) => player.pump(time))
      const order = [...running.entries()].sort(
        ([a, x], [b, y]) => Number(b === focus) - Number(a === focus) || y.since - x.since,
      )
      order.forEach(([id, machine], index) => {
        const { player } = machine
        // One that is still starting runs too, or it would never be ready.
        const rest = index >= most && player.state() === 'running'
        if (rest !== machine.resting) {
          machine.resting = rest
          player.pause(rest)
        }
        for (let i = machine.due(elapsed); i > 0; i--) if (!rest) player.pump(time)
        if (machine.texture && !rest) machine.texture.needsUpdate = true
        const volume = Math.round(loud(id) * 20) / 20
        if (volume !== machine.loud && player.state() === 'running') {
          machine.loud = volume
          player.volume(volume)
        }
      })
    },
    wake() {
      for (const { player } of running.values()) player.wake()
    },
    pause(asleep: boolean) {
      for (const { player, resting } of running.values()) if (!resting) player.pause(asleep)
    },
    clear() {
      for (const id of [...running.keys()]) drop(id)
    },
    ids: () => [...running.keys()],
  }
}
export type Machines = ReturnType<typeof createMachines>
