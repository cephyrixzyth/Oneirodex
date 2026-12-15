import { render } from '@testing-library/react'
import { sceneAt, sceneFor } from './chapters'
import { OneiSceneView } from './OneiScene'
import { NIGHTS_PER_CHAPTER } from './story'

test('chapter seven walks the library, the Paper Docks and the gate', () => {
  expect(sceneAt(6 * NIGHTS_PER_CHAPTER, 1)).toMatchObject({ chapter: 7, place: 'docks' })
  expect(sceneFor(7, 0, 'tidal').marks).toContain('tidal-causeway')
  expect(sceneFor(7, 0, 'gate').marks).toEqual(
    expect.arrayContaining(['gate-glass', 'gate-wire', 'far-beacon']),
  )
})

test('the torn lanterns are replaced and the garland stays', () => {
  for (let night = 0; night < NIGHTS_PER_CHAPTER; night++) {
    const scene = sceneFor(7, night, 'docks')
    expect(scene.lit.includes(2)).toBe(night >= 8)
    expect(scene.lit.includes(4)).toBe(night >= 15)
    expect(scene.marks.includes('docks-garland')).toBe(night >= 20)
  }
})

test('the docks draw paper lanterns and, later, the garland', () => {
  const { container, rerender } = render(<OneiSceneView scene={sceneFor(7, 3, 'docks')} />)
  expect(container.querySelectorAll('rect.od-onei__bulb')).toHaveLength(5)
  expect(container.querySelector('[data-mark="docks-garland"]')).toBeNull()
  rerender(<OneiSceneView scene={sceneFor(7, 22, 'docks')} />)
  expect(container.querySelector('[data-mark="docks-garland"]')).toBeTruthy()
})
