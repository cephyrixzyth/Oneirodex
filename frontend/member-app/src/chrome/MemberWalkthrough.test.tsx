import { expect, test } from 'vitest'
import { getMoreLinks, getPrimaryLinks } from './navConfig'
import { memberWalkthroughSteps } from './MemberWalkthrough'

test('every step points at a page or rail entry that exists', () => {
  // The smallest rail: every optional feature off.
  const links = [...getPrimaryLinks(), ...getMoreLinks({ enableActivity: false })]
  const steps = memberWalkthroughSteps()
  for (const step of steps) {
    if (step.to) expect(links.map((link) => link.to)).toContain(step.to)
    const item = step.target?.match(/data-rail-item="([^"]+)"/)?.[1]
    if (item) expect(links.map((link) => link.id)).toContain(item)
  }
})

test('the ending mentions Help and the admin tour only when they exist', () => {
  const ending = (options?: Parameters<typeof memberWalkthroughSteps>[0]) =>
    memberWalkthroughSteps(options).at(-1)!
  expect(ending().body).not.toMatch(/Help|admin/)
  expect(ending({ showHelp: true }).target).toContain('help')
  expect(ending({ isAdmin: true }).body).toMatch(/admin/)
})
