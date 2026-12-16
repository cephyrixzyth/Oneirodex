import { expect, test } from 'vitest'
import { osSupportText } from './osSupport'

test('names the systems Steam lists', () => {
  expect(osSupportText({ platforms: ['windows', 'mac', 'linux'] })).toBe('Windows · macOS · Linux')
  expect(osSupportText({ platforms: ['windows', 'amiga'] })).toBe('Windows')
  expect(osSupportText({ platforms: [] })).toBe('')
  expect(osSupportText(null)).toBe('')
})
