import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { SavePathsFact } from './SavePathsFact'

const PATHS = [
  { path: '<winAppData>/StardewValley/Saves', os: 'windows', store: 'steam' },
  { path: '<winAppData>/StardewValley/Saves', os: 'windows', store: 'gog' },
  { path: '<xdgConfig>/StardewValley/Saves', os: 'linux', store: null },
]

test('deduplicates save paths and copies the selected OS template', async () => {
  const user = userEvent.setup()
  render(<SavePathsFact paths={PATHS} />)
  expect(screen.getAllByText('<winAppData>/StardewValley/Saves')).toHaveLength(1)
  expect(screen.getByText('Windows')).toBeInTheDocument()
  expect(screen.getByText('Linux')).toBeInTheDocument()
  const buttons = screen.getAllByRole('button', { name: 'Copy save path' })
  expect(buttons).toHaveLength(2)
  await user.click(buttons[1])
  expect(await navigator.clipboard.readText()).toBe('<xdgConfig>/StardewValley/Saves')
})
