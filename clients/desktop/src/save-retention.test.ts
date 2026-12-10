import { describe, expect, it } from 'vitest'

import { installRelativeSavePaths } from './save-retention.js'

describe('installRelativeSavePaths', () => {
  it('keeps only in-folder save templates as relative folders', () => {
    expect(
      installRelativeSavePaths([
        { path: '<base>/Saves' },
        { path: '<root>/<game>/Profiles/player.cfg' },
        { path: '<winDocuments>/My Games/Title' },
        { path: '<root>/Other' },
        '<base>/config',
      ]),
    ).toEqual(['Saves', 'config', 'Profiles/player.cfg'])
  })

  it('stops at wildcards and placeholders, and drops escapes', () => {
    expect(
      installRelativeSavePaths([
        { path: '<base>/save/*.sav' },
        { path: '<base>/userdata/<storeUserId>/remote' },
        { path: '<base>/../outside' },
        { path: '<base>' },
        { path: '<base>/*' },
      ]),
    ).toEqual(['save', 'userdata'])
  })

  it('does not list a folder twice under a kept parent', () => {
    expect(
      installRelativeSavePaths([{ path: '<base>/Saves/slot1' }, { path: '<base>/Saves' }]),
    ).toEqual(['Saves'])
  })

  it('ignores payloads without save paths', () => {
    expect(installRelativeSavePaths(null)).toEqual([])
    expect(installRelativeSavePaths([{}, 3])).toEqual([])
  })
})
