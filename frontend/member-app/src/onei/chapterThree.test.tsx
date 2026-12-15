import { render } from '@testing-library/react'
import { sceneAt, sceneFor } from './chapters'
import { OneiSceneView } from './OneiScene'
import { NIGHTS_PER_CHAPTER } from './story'

test('chapter three walks the gate, the Tram Yard and the Row', () => {
  expect(sceneAt(2 * NIGHTS_PER_CHAPTER, 1)).toMatchObject({ chapter: 3, place: 'tramyard' })
  // The Row keeps its steady colors from chapter two.
  expect(sceneFor(3, 0, 'arcade').marks).toContain('arcade-steady')
  expect(sceneFor(3, 0, 'arcade').lit).toHaveLength(5)
})

test('the yard lamps on the broken wire come back with it and stay', () => {
  for (let night = 0; night < NIGHTS_PER_CHAPTER; night++) {
    const scene = sceneFor(3, night, 'tramyard')
    const mended = night >= 14
    expect(scene.lit).toEqual(mended ? [0, 1, 2, 3] : [0, 1])
    expect(scene.marks.includes('tram-wire')).toBe(mended)
  }
  expect(sceneFor(3, 19, 'gate').marks).toEqual(['gate-glass'])
  expect(sceneFor(3, 20, 'gate').marks).toEqual(['gate-glass', 'gate-wire'])
})

test('the tram sleeps dark and the wire hangs broken until it is mended', () => {
  const { container, rerender } = render(<OneiSceneView scene={sceneFor(3, 1, 'tramyard')} />)
  expect(container.querySelector('.od-onei__wire-line.is-broken')).toBeTruthy()
  expect(container.querySelector('[data-prop="tram"]')).toHaveClass('is-asleep')
  rerender(<OneiSceneView scene={sceneFor(3, 15, 'tramyard')} />)
  expect(container.querySelector('[data-mark="tram-wire"]')).toBeTruthy()
  expect(container.querySelector('[data-prop="tram"]')).not.toHaveClass('is-asleep')
  rerender(<OneiSceneView scene={sceneFor(3, 24, 'gate')} />)
  expect(container.querySelector('[data-mark="gate-wire"]')).toBeTruthy()
})
