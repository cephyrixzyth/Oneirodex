import { beforeEach, expect, test } from 'vitest'
import {
  exportLayouts,
  importLayouts,
  putLayout,
  readLayouts,
  writeLayouts,
  type NamedLayout,
} from './boardLayouts'

const layout = (name: string, w = 4): NamedLayout => ({
  name,
  layout: [{ id: 'a', x: 0, y: 0, w, h: 2 }],
  preferences: { pinned: [], hidden: [], stack: ['a'], collapsed: [] },
  quiet: false,
})

beforeEach(() => window.localStorage.clear())

test('the one unnamed layout from older versions is still offered', () => {
  const { name: _name, quiet: _quiet, ...old } = layout('x')
  window.localStorage.setItem('board:saved', JSON.stringify(old))
  expect(readLayouts('board').map((item) => item.name)).toEqual(['My saved layout'])
  // Deleting it sticks.
  writeLayouts('board', [])
  expect(readLayouts('board')).toEqual([])
})

test('saving under a used name replaces that layout, whatever the case', () => {
  const list = putLayout([layout('Wide'), layout('Tall')], layout('wide', 9))
  expect(list.map((item) => item.name)).toEqual(['wide', 'Tall'])
  expect(list[0].layout[0].w).toBe(9)
})

test('an export imports back without overwriting what is there', () => {
  const mine = [layout('Wide', 3)]
  const { layouts, added } = importLayouts('ops', exportLayouts('ops', [layout('Wide', 9)]), mine)
  expect(added).toBe(1)
  expect(layouts.map((item) => [item.name, item.layout[0].w])).toEqual([
    ['Wide', 3],
    ['Wide (2)', 9],
  ])
})

test.each([
  ['not json', 'not a layout export'],
  [JSON.stringify({ hello: 1 }), 'not a layout export'],
  [exportLayouts('activity', [layout('x')]), 'different page'],
  [exportLayouts('ops', []), 'no layouts'],
  [exportLayouts('ops', [{ name: 'x', layout: 'bad' } as unknown as NamedLayout]), 'no layouts'],
])('a file that cannot be used says why: %#', (text, reason) => {
  expect(() => importLayouts('ops', text, [])).toThrow(reason)
})

test('damaged storage reads as no layouts', () => {
  window.localStorage.setItem('board:layouts', '{oops')
  expect(readLayouts('board')).toEqual([])
})
