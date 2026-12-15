import { render } from '@testing-library/react'
import { sceneAt, sceneFor, STORY } from './chapters'
import { OneiSceneView } from './OneiScene'
import { NIGHTS_PER_CHAPTER, storyNight } from './story'

test('chapter five climbs Observatory Hill', () => {
  expect(sceneAt(4 * NIGHTS_PER_CHAPTER, 1)).toMatchObject({ chapter: 5, place: 'observatory' })
  expect(sceneFor(5, 0, 'market').lit).toHaveLength(5)
})

test('the great lamp lights on night 16 and is seen from everywhere after', () => {
  for (let night = 0; night < NIGHTS_PER_CHAPTER; night++) {
    expect(sceneFor(5, night, 'observatory').lit.includes(4)).toBe(night >= 15)
  }
  const lit = storyNight(5, 15)
  for (const scene of STORY) {
    const at = storyNight(scene.chapter, scene.night)
    expect(scene.marks.includes('far-beacon')).toBe(at >= lit)
  }
})

test('other places draw the far light; the hill itself does not', () => {
  const { container, rerender } = render(<OneiSceneView scene={sceneFor(5, 20, 'archive')} />)
  expect(container.querySelector('[data-mark="far-beacon"]')).toBeTruthy()
  rerender(<OneiSceneView scene={sceneFor(5, 10, 'archive')} />)
  expect(container.querySelector('[data-mark="far-beacon"]')).toBeNull()
  rerender(<OneiSceneView scene={sceneFor(5, 20, 'observatory')} />)
  expect(container.querySelector('[data-mark="far-beacon"]')).toBeNull()
  expect(container.querySelector('.od-onei__dome')).toBeTruthy()
})
