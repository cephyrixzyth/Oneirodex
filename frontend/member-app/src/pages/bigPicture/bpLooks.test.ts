import { countColumns, nextBpLook, readBpLook, saveBpLook, steer } from './bpLooks'

const at = { rowIndex: 1, col: 2, length: 10, columns: 4, hasMore: false }

test('shelves and spotlight move along the row and between rows', () => {
  for (const look of ['shelves', 'spotlight'] as const) {
    expect(steer(look, 'right', at)).toEqual({ kind: 'col', to: 3 })
    expect(steer(look, 'down', at)).toEqual({ kind: 'row', to: 2 })
    expect(steer(look, 'up', { ...at, rowIndex: 0 })).toEqual({ kind: 'leave' })
    expect(steer(look, 'confirm', at)).toBeNull()
  }
})

test('the wheel turns the row on its side', () => {
  expect(steer('wheel', 'down', at)).toEqual({ kind: 'col', to: 3 })
  expect(steer('wheel', 'up', { ...at, col: 0 })).toEqual({ kind: 'leave' })
  expect(steer('wheel', 'right', at)).toEqual({ kind: 'row', to: 2 })
  expect(steer('wheel', 'left', { ...at, rowIndex: 0 })).toEqual({ kind: 'row', to: 0 })
})

test('the wall moves by whole lines and only leaves the row from its edges', () => {
  expect(steer('wall', 'down', at)).toEqual({ kind: 'col', to: 6 })
  expect(steer('wall', 'down', { ...at, col: 7 })).toEqual({ kind: 'col', to: 9 })
  expect(steer('wall', 'down', { ...at, col: 9 })).toEqual({ kind: 'row', to: 2 })
  expect(steer('wall', 'down', { ...at, col: 9, hasMore: true })).toEqual({ kind: 'col', to: 10 })
  expect(steer('wall', 'up', { ...at, col: 5 })).toEqual({ kind: 'col', to: 1 })
  expect(steer('wall', 'up', at)).toEqual({ kind: 'row', to: 0 })
})

test('counts the tiles on the first line', () => {
  const tops = [0, 0, 0, 200, 200]
  const tile = (i: number) => ({ offsetTop: tops[i] }) as HTMLElement
  expect(countColumns(tile, tops.length)).toBe(3)
  expect(countColumns(() => undefined, 0)).toBe(1)
})

test('remembers the look on this screen and ignores an unknown one', () => {
  saveBpLook('wheel')
  expect(readBpLook()).toBe('wheel')
  window.localStorage.setItem('od.big-picture.look', 'gone')
  expect(readBpLook()).toBe('shelves')
  expect(nextBpLook('wall')).toBe('shelves')
  window.localStorage.clear()
})
