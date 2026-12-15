import { render } from '@testing-library/react'
import { sceneAt, sceneFor } from './chapters'
import { OneiSceneView } from './OneiScene'
import { NIGHTS_PER_CHAPTER } from './story'

test('chapter four walks the yard, Moss Market and the harbor', () => {
  expect(sceneAt(3 * NIGHTS_PER_CHAPTER, 1)).toMatchObject({ chapter: 4, place: 'market' })
  // The yard keeps its mended wire from chapter three.
  expect(sceneFor(4, 0, 'tramyard').marks).toContain('tram-wire')
  expect(sceneFor(4, 0, 'tramyard').lit).toHaveLength(4)
})

test('the bare bed lights on night 14, and the harbor seed grows into a lamp', () => {
  for (let night = 0; night < NIGHTS_PER_CHAPTER; night++) {
    expect(sceneFor(4, night, 'market').lit.includes(2)).toBe(night >= 13)
    const marks = sceneFor(4, night, 'harbor').marks
    expect(marks.includes('harbor-seedling')).toBe(night >= 8)
    expect(marks.includes('harbor-sprout')).toBe(night >= 20)
  }
  // Earlier chapters never show it.
  expect(sceneFor(1, 24, 'harbor').marks).toEqual([])
})

test('the harbor draws the seedling, then the grown lamp', () => {
  const { container, rerender } = render(<OneiSceneView scene={sceneFor(4, 3, 'harbor')} />)
  expect(container.querySelector('.od-onei__grown')).toBeNull()
  rerender(<OneiSceneView scene={sceneFor(4, 10, 'harbor')} />)
  expect(container.querySelector('[data-mark="harbor-seedling"]')).toBeTruthy()
  rerender(<OneiSceneView scene={sceneFor(4, 22, 'harbor')} />)
  expect(container.querySelector('[data-mark="harbor-sprout"]')).toBeTruthy()
  expect(container.querySelector('[data-mark="harbor-seedling"]')).toBeNull()
  rerender(<OneiSceneView scene={sceneFor(4, 0, 'market')} />)
  expect(container.querySelectorAll('.od-onei__lamp.is-grown')).toHaveLength(5)
  expect(container.querySelectorAll('.od-onei__lamp.is-dark')).toHaveLength(1)
})
