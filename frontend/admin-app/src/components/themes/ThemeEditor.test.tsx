import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import { getJson, postJson } from '../../api/adminApi'
import { recipeToText, STARTERS } from './themeRecipe'
import { ThemeEditor } from './ThemeEditor'

vi.mock('../../api/adminApi', () => ({ getJson: vi.fn(), postJson: vi.fn() }))

const room = {
  slug: 'default',
  name: 'Default',
  light: false,
  colours: {
    background: '#0b0d10',
    surface: '#141820',
    text: '#f2f4f8',
    muted: '#c4ccd8',
    accent: '#2fd67b',
  },
}

beforeEach(() => {
  vi.mocked(getJson).mockResolvedValue({ rooms: [room], made: {} })
})

test('an unreadable colour is spotted, fixed with one press and saved', async () => {
  const onSaved = vi.fn()
  render(<ThemeEditor onSaved={onSaved} />)
  fireEvent.change(await screen.findByLabelText('Name'), { target: { value: 'Mine' } })
  expect(screen.getByText(/easy to read/)).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Quiet text'), { target: { value: '#333333' } })
  expect(screen.getByText(/Quiet text is hard to read/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /^Use #/ }))
  expect(screen.getByText(/easy to read/)).toBeInTheDocument()

  vi.mocked(postJson).mockResolvedValue({ rooms: [room], made: {}, folder: 'mine' })
  fireEvent.click(screen.getByRole('button', { name: 'Save theme' }))
  await waitFor(() => expect(onSaved).toHaveBeenCalled())
  expect(postJson).toHaveBeenCalledWith(
    '/api/admin/themes/editor',
    expect.objectContaining({ name: 'Mine', base: 'default', replace: null }),
  )
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument()
})

test('pasted theme text opens in the editor', async () => {
  render(<ThemeEditor onSaved={vi.fn()} />)
  fireEvent.change(await screen.findByLabelText('Theme text from someone else'), {
    target: { value: recipeToText(STARTERS[1]) },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Open it' }))
  expect(screen.getByLabelText('Name')).toHaveValue(STARTERS[1].name)
  expect(screen.getByLabelText('Accent')).toHaveValue(STARTERS[1].accent)
})
