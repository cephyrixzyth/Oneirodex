import { render } from '@testing-library/react'
import { sceneAt, sceneFor } from './chapters'
import { OneiSceneView } from './OneiScene'
import { NIGHTS_PER_CHAPTER } from './story'

test('chapter eight walks the docks, Signal Grove and the Tram Yard', () => {
  expect(sceneAt(7 * NIGHTS_PER_CHAPTER, 1)).toMatchObject({ chapter: 8, place: 'grove' })
  expect(sceneFor(8, 0, 'docks').marks).toContain('docks-garland')
  expect(sceneFor(8, 0, 'tramyard').marks).toContain('tram-wire')
})

test('the silent mast sings again on night 14, and the yard mast stays from night 20', () => {
  for (let night = 0; night < NIGHTS_PER_CHAPTER; night++) {
    const grove = sceneFor(8, night, 'grove')
    expect(grove.lit.includes(2)).toBe(night >= 13)
    expect(grove.marks.includes('grove-song')).toBe(night >= 13)
    expect(sceneFor(8, night, 'tramyard').marks.includes('yard-mast')).toBe(night >= 19)
  }
})

test('a silent mast has no hum; the singing grove and the yard mast are drawn', () => {
  const { container, rerender } = render(<OneiSceneView scene={sceneFor(8, 1, 'grove')} />)
  expect(container.querySelectorAll('.od-onei__hum')).toHaveLength(4)
  expect(container.querySelector('[data-mast="2"] .od-onei__hum')).toBeNull()
  rerender(<OneiSceneView scene={sceneFor(8, 20, 'grove')} />)
  expect(container.querySelectorAll('.od-onei__hum.is-song')).toHaveLength(5)
  rerender(<OneiSceneView scene={sceneFor(8, 22, 'tramyard')} />)
  expect(container.querySelector('[data-mark="yard-mast"]')).toBeTruthy()
})
