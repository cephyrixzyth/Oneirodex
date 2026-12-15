import { render } from '@testing-library/react'
import { sceneAt, sceneFor } from './chapters'
import { OneiSceneView } from './OneiScene'
import { NIGHTS_PER_CHAPTER } from './story'

test('chapter six walks the hill, the Tidal Library and the harbor', () => {
  expect(sceneAt(5 * NIGHTS_PER_CHAPTER, 1)).toMatchObject({ chapter: 6, place: 'tidal' })
  // The hill's great lamp and the harbor's grown lamp stay from earlier chapters.
  expect(sceneFor(6, 0, 'observatory').lit).toContain(4)
  expect(sceneFor(6, 0, 'harbor').marks).toEqual(
    expect.arrayContaining(['harbor-sprout', 'far-beacon']),
  )
})

test('the drifted lamps come home and the new causeway stays above the tide', () => {
  for (let night = 0; night < NIGHTS_PER_CHAPTER; night++) {
    const scene = sceneFor(6, night, 'tidal')
    expect(scene.lit.includes(1)).toBe(night >= 10)
    expect(scene.lit.includes(3)).toBe(night >= 17)
    expect(scene.marks.includes('tidal-causeway')).toBe(night >= 17)
  }
})

test('a lost lamp has no shelf, and the causeway is sunk until it is raised', () => {
  const { container, rerender } = render(<OneiSceneView scene={sceneFor(6, 4, 'tidal')} />)
  expect(container.querySelectorAll('.od-onei__shelf')).toHaveLength(3)
  expect(container.querySelector('.od-onei__sunk')).toBeTruthy()
  rerender(<OneiSceneView scene={sceneFor(6, 20, 'tidal')} />)
  expect(container.querySelectorAll('.od-onei__shelf')).toHaveLength(5)
  expect(container.querySelector('[data-mark="tidal-causeway"]')).toBeTruthy()
})
