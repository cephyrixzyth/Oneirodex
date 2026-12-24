import { expect, test } from 'vitest'
import { isAdminAppPath } from './AdminLink'
import { ADMIN_WALKTHROUGH_STEPS } from './AdminWalkthrough'
import { ADMIN_NAV, HUB_LINKS } from './navConfig'

test('every step opens a rail page, under the section it names', () => {
  for (const step of ADMIN_WALKTHROUGH_STEPS) {
    expect(isAdminAppPath(step.to!)).toBe(true)
    const section = ADMIN_NAV.find((nav) => nav.label === step.section)
    if (!step.section) continue
    expect(HUB_LINKS[section!.id].map((link) => link.href)).toContain(step.to)
  }
})

test('the tour reaches every admin section', () => {
  const visited = new Set(ADMIN_WALKTHROUGH_STEPS.map((step) => step.section).filter(Boolean))
  expect([...visited]).toEqual(ADMIN_NAV.map((nav) => nav.label))
})
