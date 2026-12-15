import { render, screen } from '@testing-library/react'
import { OneiSceneView } from './OneiScene'
import { sceneFor } from './chapters'

test('a scene is one labelled image with its lamps and residents', () => {
  const scene = sceneFor(1, 2, 'archive')
  const { container } = render(<OneiSceneView scene={scene} light="predawn" />)
  expect(
    screen.getByRole('img', {
      name: 'Archive Steps. One lamp on the steps is dark. The route bends around it.',
    }),
  ).toBeInTheDocument()
  expect(container.querySelectorAll('.od-onei__lamp.is-dark')).toHaveLength(1)
  expect(container.querySelector('.od-onei__lamp.is-dark')?.getAttribute('data-lamp')).toBe('4')
  expect(container.querySelector('[data-pose="walk"]')).toBeTruthy()
  expect(container.querySelector('figure')).toHaveClass('od-onei--predawn')
  // Decoration only: nothing focusable or clickable.
  expect(container.querySelector('a, button, [tabindex]')).toBeNull()
})

test('the relit lamp and the spark show on the night it comes back', () => {
  const { container } = render(<OneiSceneView scene={sceneFor(1, 18, 'archive')} />)
  expect(container.querySelectorAll('.od-onei__lamp.is-dark')).toHaveLength(0)
  expect(container.querySelector('[data-prop="spark"]')).toBeTruthy()
  expect(container.querySelector('[data-prop="wick"]')).toBeTruthy()
})

test('weather is laid over the scene and named for screen readers', () => {
  const scene = sceneFor(1, 3, 'gate')
  const { container, rerender } = render(<OneiSceneView scene={scene} weather="rain" />)
  expect(container.querySelector('[data-weather="rain"]')).toBeTruthy()
  expect(container.querySelector('.od-onei__stars')).toBeNull()
  expect(screen.getByRole('img').getAttribute('aria-label')).toMatch(/Rain is falling\.$/)
  rerender(<OneiSceneView scene={scene} weather="clear" light="dusk" />)
  expect(container.querySelector('.od-onei__weather')).toBeNull()
  expect(container.querySelector('.od-onei__stars')).toBeTruthy()
  expect(container.querySelector('.od-onei__horizon')).toBeTruthy()
})
