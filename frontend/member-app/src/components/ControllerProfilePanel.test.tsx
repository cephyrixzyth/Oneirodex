import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { ControllerProfilePanel } from './ControllerProfilePanel'

afterEach(() => {
  vi.restoreAllMocks()
})

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify({ ok: true, ...(body as object) }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

test('starts from a preset, edits a row and saves the mapping', async () => {
  let saved: unknown = null
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    if (init?.method === 'PUT') {
      saved = JSON.parse(String(init.body))
      const mapping = (saved as { mapping: Record<string, string> }).mapping
      return json({ profile: { game_uuid: 'g', mapping, updated_at: null } })
    }
    return json({
      profile: null,
      controls: ['a', 'b', 'start', 'dpad_up'],
      keys: [
        'A',
        'Z',
        'X',
        'Up',
        'Enter',
        'Escape',
        'Space',
        'Ctrl',
        'Shift',
        'Tab',
        'E',
        'Q',
        'W',
        'S',
        'D',
        'Down',
        'Left',
        'Right',
      ],
    })
  })
  const user = userEvent.setup()
  render(<ControllerProfilePanel gameUuid="g" />)

  const a = await screen.findByLabelText('A / Cross')
  expect(a).toHaveValue('')
  await user.click(screen.getByRole('button', { name: 'Start from Arrows and Z/X' }))
  expect(a).toHaveValue('Z')
  await user.selectOptions(screen.getByLabelText('B / Circle'), 'Escape')
  await user.click(screen.getByRole('button', { name: 'Save layout' }))

  expect(saved).toMatchObject({ mapping: { a: 'Z', b: 'Escape', start: 'Enter', dpad_up: 'Up' } })
})
