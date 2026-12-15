import { render } from '@testing-library/react'
import { sceneAt, sceneFor } from './chapters'
import { OneiSceneView } from './OneiScene'
import { NIGHTS_PER_CHAPTER } from './story'

test('chapter nine walks the grove, the Orchard Roofs and the market', () => {
  expect(sceneAt(8 * NIGHTS_PER_CHAPTER, 1)).toMatchObject({ chapter: 9, place: 'orchard' })
  expect(sceneFor(9, 0, 'grove').marks).toContain('grove-song')
  expect(sceneFor(9, 0, 'market').lit).toHaveLength(5)
})

test('the green fruit lamps ripen, and the market keeps the light-fruit', () => {
  for (let night = 0; night < NIGHTS_PER_CHAPTER; night++) {
    const orchard = sceneFor(9, night, 'orchard')
    expect(orchard.lit.includes(1)).toBe(night >= 9)
    expect(orchard.lit.includes(3)).toBe(night >= 16)
    expect(sceneFor(9, night, 'market').marks.includes('market-fruit')).toBe(night >= 19)
  }
  // Earlier market scenes never had it.
  expect(sceneFor(5, 24, 'market').marks).not.toContain('market-fruit')
})

test('fruit lamps hang without posts; the fruit stall shows once filled', () => {
  const { container, rerender } = render(<OneiSceneView scene={sceneFor(9, 1, 'orchard')} />)
  expect(container.querySelectorAll('.od-onei__lamp.is-fruit')).toHaveLength(5)
  expect(container.querySelectorAll('.od-onei__lamp .od-onei__post')).toHaveLength(0)
  expect(container.querySelectorAll('.od-onei__lamp.is-dark')).toHaveLength(2)
  rerender(<OneiSceneView scene={sceneFor(9, 22, 'market')} />)
  expect(container.querySelector('[data-mark="market-fruit"]')).toBeTruthy()
})
