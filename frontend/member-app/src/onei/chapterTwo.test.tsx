import { render } from '@testing-library/react'
import { sceneAt, sceneFor } from './chapters'
import { OneiSceneView } from './OneiScene'
import { NIGHTS_PER_CHAPTER } from './story'

test('chapter two follows chapter one and walks to Arcade Row', () => {
  expect(sceneAt(NIGHTS_PER_CHAPTER, 1)).toMatchObject({ chapter: 2, night: 0, place: 'arcade' })
  expect(sceneAt(NIGHTS_PER_CHAPTER - 1, 1)).toMatchObject({ chapter: 1, place: 'gate' })
})

test('the Row’s shuttered lamps light on their nights and stay lit', () => {
  for (let night = 0; night < NIGHTS_PER_CHAPTER; night++) {
    const { lit } = sceneFor(2, night, 'arcade')
    expect(lit.includes(1)).toBe(night >= 9)
    expect(lit.includes(3)).toBe(night >= 16)
    expect(sceneFor(2, night, 'arcade').marks.includes('arcade-steady')).toBe(night >= 16)
  }
})

test('Wick’s colored glass stays in the gate lamp from night 21', () => {
  expect(sceneFor(2, 19, 'gate').marks).not.toContain('gate-glass')
  expect(sceneFor(2, 20, 'gate').marks).toContain('gate-glass')
  expect(sceneFor(2, 24, 'gate').marks).toContain('gate-glass')
  // Chapter one never shows it.
  expect(sceneFor(1, 24, 'gate').marks).toEqual([])
})

test('the Row draws flickering colored lamps and shutters until the last one opens', () => {
  const { container, rerender } = render(<OneiSceneView scene={sceneFor(2, 2, 'arcade')} />)
  expect(container.querySelectorAll('.od-onei__shutter')).toHaveLength(2)
  expect(container.querySelectorAll('.od-onei__lamp.is-flicker')).toHaveLength(3)
  expect(container.querySelector('.od-onei__lamp[data-hue="2"]')).toBeTruthy()
  rerender(<OneiSceneView scene={sceneFor(2, 17, 'arcade')} />)
  expect(container.querySelectorAll('.od-onei__shutter')).toHaveLength(0)
  expect(container.querySelectorAll('.od-onei__lamp.is-flicker')).toHaveLength(0)
  rerender(<OneiSceneView scene={sceneFor(2, 22, 'gate')} />)
  expect(container.querySelector('.od-onei__lamp[data-lamp="3"]')?.getAttribute('data-hue')).toBe(
    '2',
  )
})
