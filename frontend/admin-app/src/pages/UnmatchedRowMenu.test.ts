import { expect, test } from 'vitest'
import { quickMatchQuery } from './UnmatchedRowMenu'

test.each([
  ['Super Boss Gaiden (Japan) [v1.2].sfc', 'Super Boss Gaiden'],
  ['Sonic.md', 'Sonic'],
  ['F.E.A.R', 'F.E.A.R'],
  ['Portal 2', 'Portal 2'],
])('searches for %s as %s', (folder_name, wanted) => {
  expect(quickMatchQuery({ id: 1, folder_name } as any)).toBe(wanted)
})
