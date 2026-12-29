import * as THREE from 'three'
import { buildRoomPieces, coatOf } from './roomPieces'

test('each piece stands where it was put, and a game’s pieces lead to the game', () => {
  const load = vi.fn()
  const loader = { load } as unknown as THREE.TextureLoader
  const game = { uuid: 'g1', name: 'Harbor', cover_url: '/static/x.jpg' }
  const root = buildRoomPieces(
    [
      { kind: 'figure', x: 1, z: 2, turn: 90, game },
      {
        kind: 'poster',
        x: 0,
        z: 0,
        turn: 0,
        game: { ...game, cover_url: 'https://elsewhere/x.jpg' },
      },
      { kind: 'figure', x: 0, z: 0, turn: 0, game: null },
      ...(['plant', 'lamp', 'table', 'beanbag', 'crate', 'rug'] as const).map((kind) => ({
        kind,
        x: 0,
        z: 0,
        turn: 0,
      })),
    ],
    loader,
    vi.fn(),
  )
  expect(root.children).toHaveLength(9)
  expect(root.children.every((piece) => piece.children.length > 0)).toBe(true)
  expect(root.children[0].position.toArray()).toEqual([1, 0, 2])
  expect(root.children[0].rotation.y).toBeCloseTo(Math.PI / 2)
  const targets: THREE.Object3D[] = root.userData.targets
  expect(new Set(targets.map((part) => part.userData.action))).toEqual(new Set(['g1']))
  // Covers come from this server only.
  expect(load).toHaveBeenCalledTimes(1)
  expect(coatOf('g1')).toBe(coatOf('g1'))
})
