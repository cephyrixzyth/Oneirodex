import type * as THREE from 'three'
import type { ArcadeSettings } from '../settings'

export type GameId = 'bowling' | 'skee' | 'hoops' | 'darts' | 'hockey' | 'moles' | 'punch'
export type Noise = 'roll' | 'knock' | 'pin' | 'good' | 'bad' | 'end' | 'swish'

/** A hand as a game sees it, in the space of that game: the player looks along -z. */
export interface GameHand {
  key: number
  at: THREE.Vector3
  turn: THREE.Quaternion
  /** Metres a second over the last moment. */
  speed: THREE.Vector3
  grip: boolean
  /** The grip closed in this very frame. */
  took: boolean
  /** The grip opened in this very frame. */
  let: boolean
  buzz: (strength: number, milliseconds: number) => void
}
export interface GameInput {
  /** Where somebody points on a screen, or null in a headset. */
  ray: THREE.Ray | null
  hands: GameHand[]
}
export interface GameView {
  id: GameId
  name: string
  running: boolean
  score: number
  best: number
  /** Seconds left, for games against the clock. */
  time: number | null
  /** What is going on, in a sentence. */
  note: string
  /** How hard the next throw is, 0 to 1, while a button is held. */
  power: number | null
}
export interface Game {
  id: GameId
  name: string
  /** How to play it: with a mouse, and with the hands. */
  help: { screen: string; hands: string }
  group: THREE.Group
  /** Where to stand on a screen, in the space of the game. */
  stand: { x: number; z: number; pitch: number; fov: number }
  /** What stands in the way: half sizes around a middle, in the space of the game. */
  size: { x: number; z: number; w: number; d: number }[]
  target: THREE.Object3D
  readonly running: boolean
  start(): void
  stop(): void
  /** A mouse button or a key goes down, and up again. */
  press(ray: THREE.Ray): void
  release(ray: THREE.Ray): void
  tick(seconds: number, input: GameInput): void
  view(): Pick<GameView, 'score' | 'time' | 'note' | 'power'>
  dispose(): void
}
export interface GameHost {
  settings: () => ArcadeSettings
  noise: (kind: Noise, loud?: number) => void
  finish: (id: GameId, score: number, badges: string[]) => void
}
