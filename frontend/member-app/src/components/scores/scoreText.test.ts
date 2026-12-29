import { describe, expect, it } from 'vitest'
import { boardName, readTime, scoreText, timeText } from './scoreText'

describe('times', () => {
  it('writes only the parts that say something', () => {
    expect(timeText(3723450)).toBe('1:02:03.450')
    expect(timeText(125000, 0)).toBe('2:05')
    expect(timeText(45550, 1)).toBe('0:45.5')
  })

  it('reads what people type', () => {
    expect(readTime('1:02:03.45')).toBe(3723450)
    expect(readTime('2:05')).toBe(125000)
    expect(readTime(' 45,5 ')).toBe(45500)
    expect(readTime('90')).toBe(90000)
    expect(readTime('75:30')).toBe(4530000)
  })

  it('turns down what is no time', () => {
    for (const text of ['', 'fast', '1:75', '1:70:10', '0', '1:2:3:4', '-5'])
      expect(readTime(text)).toBeNull()
  })

  it('reads back what it wrote', () => {
    for (const ms of [1, 999, 60000, 3599999, 3600001]) expect(readTime(timeText(ms))).toBe(ms)
  })
})

it('names boards and values by kind', () => {
  expect(boardName({ kind: 'time', board: '' })).toBe('Fastest time')
  expect(boardName({ kind: 'low', board: 'Deaths' })).toBe('Fewest: Deaths')
  expect(scoreText('time', 61000)).toBe('1:01.000')
})
