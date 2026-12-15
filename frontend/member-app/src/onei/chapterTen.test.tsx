import { render } from '@testing-library/react'
import { CHAPTERS, sceneAt, sceneFor, STORY, STORY_NIGHTS } from './chapters'
import { OneiSceneView } from './OneiScene'
import { LAMP_COUNT, NIGHTS_PER_CHAPTER, storyNight } from './story'

test('chapter ten is the last: the orchard, the lighthouse and the harbor', () => {
  expect(CHAPTERS).toHaveLength(10)
  expect(sceneAt(9 * NIGHTS_PER_CHAPTER, 1)).toMatchObject({ chapter: 10, place: 'lighthouse' })
  expect(sceneAt(STORY_NIGHTS + 100, 2).caption).toMatch(/Every lamp is lit\.$/)
})

test('the causeway lamps light one by one, then the lighthouse', () => {
  const relit = [0, 4, 9, 14, 19]
  for (let night = 0; night < NIGHTS_PER_CHAPTER; night++) {
    const { lit } = sceneFor(10, night, 'lighthouse')
    relit.forEach((from, index) => expect(lit.includes(index)).toBe(night >= from))
  }
})

test('on the last night every lamp in the city is lit', () => {
  const lastNight = STORY.filter((s) => s.chapter === 10 && s.night === NIGHTS_PER_CHAPTER - 1)
  for (const scene of lastNight) expect(scene.lit).toHaveLength(LAMP_COUNT[scene.place])
  // Every place's last scene in the story has all its lamps.
  const places = new Set(STORY.map((s) => s.place))
  for (const place of places) {
    const last = STORY.filter((s) => s.place === place).at(-1)!
    expect(last.lit).toHaveLength(LAMP_COUNT[place])
  }
})

test('the beam shows everywhere after the lighthouse is lit', () => {
  const lit = storyNight(10, 19)
  for (const scene of STORY) {
    expect(scene.marks.includes('lighthouse-beam')).toBe(
      storyNight(scene.chapter, scene.night) >= lit,
    )
  }
  const { container, rerender } = render(<OneiSceneView scene={sceneFor(10, 22, 'harbor')} />)
  expect(container.querySelector('.od-onei__far-lighthouse')).toBeTruthy()
  rerender(<OneiSceneView scene={sceneFor(10, 22, 'lighthouse')} />)
  expect(container.querySelector('.od-onei__far-lighthouse')).toBeNull()
  expect(container.querySelector('[data-mark="lighthouse-beam"]')).toBeTruthy()
})
