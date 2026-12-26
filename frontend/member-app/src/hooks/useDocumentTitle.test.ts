import { renderHook } from '@testing-library/react'
import { expect, test } from 'vitest'
import { useDocumentTitle } from './useDocumentTitle'

test('names the tab after the page and follows changes', () => {
  const { rerender } = renderHook(({ title }) => useDocumentTitle(title), {
    initialProps: { title: 'Downloads' },
  })
  expect(document.title).toBe('Downloads · Oneirodex')
  rerender({ title: '' })
  expect(document.title).toBe('Oneirodex')
})

test('leaves the tab alone while disabled', () => {
  document.title = 'Night Ferry · Oneirodex'
  renderHook(() => useDocumentTitle('Game', false))
  expect(document.title).toBe('Night Ferry · Oneirodex')
})
