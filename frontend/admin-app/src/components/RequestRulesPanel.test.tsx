import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { getJson, putJson } from '../api/adminApi'
import { RequestRulesPanel } from './RequestRulesPanel'

vi.mock('../api/adminApi', () => ({ getJson: vi.fn(), putJson: vi.fn() }))

const state = {
  rules: { approve_members: [], approve_systems: ['SNES'], weekly_limit: null },
  members: [{ id: 2, name: 'jo' }],
  systems: [
    { id: 'GBA', name: 'Game Boy Advance' },
    { id: 'SNES', name: 'Super Nintendo' },
  ],
}

test('saves who and what is approved, and the weekly limit', async () => {
  vi.mocked(getJson).mockResolvedValue(state)
  vi.mocked(putJson).mockResolvedValue(state)
  render(<RequestRulesPanel />)
  await userEvent.click(await screen.findByRole('checkbox', { name: 'jo' }))
  await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Add a system' }), 'GBA')
  await userEvent.click(screen.getByRole('checkbox', { name: 'Super Nintendo' }))
  await userEvent.type(screen.getByRole('spinbutton'), '3')
  await userEvent.click(screen.getByRole('button', { name: 'Save request rules' }))
  expect(putJson).toHaveBeenCalledWith('/api/admin/request-rules', {
    approve_members: [2],
    approve_systems: ['GBA'],
    weekly_limit: 3,
  })
  expect(await screen.findByText('Saved.')).toBeInTheDocument()
})
