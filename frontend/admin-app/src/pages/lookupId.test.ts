import { expect, test } from 'vitest'
import { parseLookupId } from './lookupId'

test('recognizes IGDB, Steam and GOG IDs and store links typed into Fix search', () => {
  expect(parseLookupId('igdb:1942')).toEqual({ kind: 'igdb', id: 1942, label: 'IGDB ID 1942' })
  expect(parseLookupId(' IGDB # 77 ')).toEqual({ kind: 'igdb', id: 77, label: 'IGDB ID 77' })
  expect(parseLookupId('steam:220')).toEqual({
    kind: 'store',
    term: 'steam:220',
    label: 'Steam app 220',
  })
  expect(parseLookupId('https://store.steampowered.com/app/220/HalfLife_2/')).toEqual({
    kind: 'store',
    term: 'steam:220',
    label: 'Steam app 220',
  })
  expect(parseLookupId('store.steampowered.com/app/620')?.label).toBe('Steam app 620')
  expect(parseLookupId('gog:1207658924')).toEqual({
    kind: 'store',
    term: 'gog:1207658924',
    label: 'GOG product 1207658924',
  })
  expect(parseLookupId('https://www.gog.com/en/game/the_witcher')).toEqual({
    kind: 'store',
    term: 'https://www.gog.com/en/game/the_witcher',
    label: 'GOG store link',
  })
})

test('leaves names, bare numbers and zero IDs alone', () => {
  for (const name of ['1942', '2064 Read Only Memories', 'Steam Punk Saga', 'igdb', 'igdb:0', '']) {
    expect(parseLookupId(name)).toBeNull()
  }
  expect(parseLookupId(null)).toBeNull()
  expect(parseLookupId('steam:0')).toBeNull()
  expect(parseLookupId('gog:123')).toBeNull()
})
