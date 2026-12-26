import { expect, test } from 'vitest'
import { dominantColor } from './coverTint'

const fill = (count: number, rgba: number[]) => Array.from({ length: count }, () => rgba).flat()

test('a small bright logo beats a large grey background', () => {
  expect(
    dominantColor([...fill(90, [120, 120, 124, 255]), ...fill(10, [220, 30, 40, 255])]),
  ).toBe('rgb(220 30 40)')
})

test('art without a real colour gives nothing', () => {
  expect(dominantColor(fill(50, [90, 90, 90, 255]))).toBeNull()
  expect(dominantColor(fill(50, [255, 0, 0, 0]))).toBeNull()
  expect(dominantColor([])).toBeNull()
})
