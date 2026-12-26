import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { AuthApp } from './AuthApp'

const json = (body: object, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const answers: Record<string, () => Response> = {}

beforeEach(() => {
  window.history.replaceState({}, '', '/login?next=/library')
  answers['/api/auth/runtime-bootstrap'] = () =>
    json({ csrf_token: 'token', oidc_enabled: false, oidc_display_name: '' })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const path = String(input instanceof Request ? input.url : input).split('?')[0]
      return (answers[path] ?? (() => json({ notices: [] })))()
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

test('asks for a code after the password, and shows a wrong one', async () => {
  answers['/api/auth/login'] = () => json({ second_factor: true })
  answers['/api/auth/second-factor'] = () => json({ error: 'That code is not right.' }, 401)
  const navigate = vi.fn()
  render(<AuthApp navigate={navigate} />)
  fireEvent.change(await screen.findByLabelText('Username'), { target: { value: 'mira' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret-word' } })
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))

  await userEvent.type(await screen.findByLabelText('Code'), '000000{enter}')
  expect(await screen.findByRole('alert')).toHaveTextContent('That code is not right.')
  expect(navigate).not.toHaveBeenCalled()

  await userEvent.click(screen.getByRole('button', { name: 'Use a recovery code' }))
  answers['/api/auth/second-factor'] = () => json({ next_url: '/library' })
  await userEvent.type(screen.getByLabelText('Recovery code'), 'abcd-efgh-jkmn-pqrs{enter}')
  await waitFor(() => expect(navigate).toHaveBeenCalledWith('/library'))
})

test('the plain form lands on the code step', async () => {
  window.history.replaceState({}, '', '/login?step=code')
  render(<AuthApp navigate={vi.fn()} />)
  expect(await screen.findByRole('heading', { name: 'Enter your code' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Back' }))
  expect(screen.getByLabelText('Password')).toBeInTheDocument()
})

test('no passkey button where the browser cannot use one', async () => {
  render(<AuthApp navigate={vi.fn()} />)
  await screen.findByLabelText('Password')
  expect(screen.queryByRole('button', { name: 'Sign in with a passkey' })).toBeNull()
})
