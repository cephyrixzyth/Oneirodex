import { createRef } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QuickReplies } from './QuickReplies'

test('a reply goes into the message box, and the list is the member’s own', async () => {
  window.localStorage.clear()
  const onPick = vi.fn()
  const box = createRef<HTMLTextAreaElement>()
  const { rerender } = render(<QuickReplies body="" onPick={onPick} composerRef={box} />)
  await userEvent.click(screen.getByText('Ready-made replies'))
  await userEvent.click(screen.getByRole('button', { name: 'Good game!' }))
  expect(onPick).toHaveBeenCalledWith('Good game!')

  rerender(<QuickReplies body="Pizza first" onPick={onPick} composerRef={box} />)
  await userEvent.click(screen.getByRole('button', { name: 'Keep what I typed' }))
  expect(screen.getByRole('button', { name: 'Pizza first' })).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Edit the list' }))
  await userEvent.click(screen.getByRole('button', { name: 'Remove “Good game!”' }))
  expect(JSON.parse(window.localStorage.getItem('od.chat.replies') || '')).not.toContain(
    'Good game!',
  )
})
