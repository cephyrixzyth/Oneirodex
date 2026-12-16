import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { MyDataLinks } from './AccountPanels'

test('offers JSON and CSV downloads of your data', () => {
  render(<MyDataLinks />)
  expect(screen.getByRole('link', { name: 'Download JSON' }).getAttribute('href')).toBe(
    '/api/me/export.json',
  )
  expect(
    screen.getByRole('link', { name: 'Download CSV (one row per game)' }).getAttribute('href'),
  ).toBe('/api/me/export.csv')
})
