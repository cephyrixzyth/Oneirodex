import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ONEI_IDLE_STORAGE_KEY, oneiIdlePreview } from '@oneirodex/ui'
import { OneiIdleScreen } from './OneiIdleScreen'

vi.mock('./oneiWorld', () => ({
  useOneiNight: () => 18,
}))

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <OneiIdleScreen idleMs={1000} />
      <button type="button" onClick={onPageClick}>
        Page button
      </button>
    </MemoryRouter>,
  )
}

vi.mock('../api/browse', () => ({
  fetchBrowseGames: vi.fn(async () => ({ games: [{ uuid: 'g' }], pages: 1 })),
}))
vi.mock('../api/gameDetails', () => ({
  fetchGameDetails: vi.fn(async () => ({ name: 'Harbor', backdrop_url: '/static/wide.jpg' })),
}))

const onPageClick = vi.fn()

beforeEach(() => {
  vi.useFakeTimers()
  onPageClick.mockReset()
  window.localStorage.removeItem(ONEI_IDLE_STORAGE_KEY)
})

afterEach(() => {
  vi.useRealTimers()
})

test('shows the household night after the page sits idle, and any key wakes it', () => {
  renderAt('/library')
  expect(screen.queryByTestId('onei-idle')).toBeNull()
  act(() => {
    vi.advanceTimersByTime(1001)
  })
  const idle = screen.getByTestId('onei-idle')
  expect(idle).toHaveTextContent('Night 19 of 25')
  expect(idle.querySelector('a, button, [tabindex]')).toBeNull()
  fireEvent.keyDown(window, { key: 'a' })
  expect(screen.queryByTestId('onei-idle')).toBeNull()
})

test('the waking press does not click the page underneath', () => {
  renderAt('/library')
  act(() => {
    vi.advanceTimersByTime(1001)
  })
  const button = screen.getByRole('button', { name: 'Page button' })
  fireEvent.pointerDown(button)
  fireEvent.click(button)
  expect(onPageClick).not.toHaveBeenCalled()
  expect(screen.queryByTestId('onei-idle')).toBeNull()
  fireEvent.click(button)
  expect(onPageClick).toHaveBeenCalledTimes(1)
})

test('activity keeps postponing it', () => {
  renderAt('/library')
  act(() => {
    vi.advanceTimersByTime(800)
  })
  fireEvent.pointerMove(window)
  act(() => {
    vi.advanceTimersByTime(800)
  })
  expect(screen.queryByTestId('onei-idle')).toBeNull()
})

test('stays away while watching trailers or when turned off on this device', () => {
  renderAt('/trailers')
  act(() => {
    vi.advanceTimersByTime(5000)
  })
  expect(screen.queryByTestId('onei-idle')).toBeNull()
})

test('respects the device setting', () => {
  window.localStorage.setItem(ONEI_IDLE_STORAGE_KEY, 'off')
  renderAt('/library')
  act(() => {
    vi.advanceTimersByTime(5000)
  })
  expect(screen.queryByTestId('onei-idle')).toBeNull()
})

test('controller input keeps the page awake and wakes the city', () => {
  let timestamp = 1
  const pad = {
    index: 0,
    connected: true,
    get timestamp() {
      return timestamp
    },
  }
  const original = Object.getOwnPropertyDescriptor(navigator, 'getGamepads')
  Object.defineProperty(navigator, 'getGamepads', {
    configurable: true,
    value: () => [pad],
  })
  try {
    renderAt('/library')
    // Playing with a pad only: no pointer or key events reach the page.
    for (let i = 0; i < 4; i += 1) {
      act(() => {
        timestamp += 1
        vi.advanceTimersByTime(500)
      })
    }
    expect(screen.queryByTestId('onei-idle')).toBeNull()
    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(screen.getByTestId('onei-idle')).toBeInTheDocument()
    act(() => {
      timestamp += 1
      vi.advanceTimersByTime(500)
    })
    expect(screen.queryByTestId('onei-idle')).toBeNull()
  } finally {
    if (original) Object.defineProperty(navigator, 'getGamepads', original)
    else delete (navigator as { getGamepads?: unknown }).getGamepads
  }
})

// jsdom has no PointerEvent, so fireEvent.pointerMove would lose the position.
const moveTo = (screenX: number) =>
  fireEvent(window, new MouseEvent('pointermove', { screenX, screenY: 10 }))

test('Preferences can play it right away, and a hand still on the mouse does not end it', () => {
  renderAt('/library')
  act(() => {
    oneiIdlePreview()?.()
  })
  expect(screen.getByTestId('onei-idle')).toBeInTheDocument()
  moveTo(10)
  expect(screen.getByTestId('onei-idle')).toBeInTheDocument()
  act(() => {
    vi.advanceTimersByTime(2000)
  })
  // The same spot again is the page changing under the pointer, not a hand.
  moveTo(10)
  expect(screen.getByTestId('onei-idle')).toBeInTheDocument()
  moveTo(40)
  expect(screen.queryByTestId('onei-idle')).toBeNull()
})

test('there is nothing to play on pages that stay awake', () => {
  renderAt('/trailers')
  expect(oneiIdlePreview()).toBeNull()
})

test('shows the still scene where the browser cannot draw the show', async () => {
  vi.useRealTimers()
  const draw = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  renderAt('/library')
  act(() => {
    oneiIdlePreview()?.()
  })
  expect(
    await screen.findByRole('img', { name: /^(Launch Gate|Harbor|Black|Archive)/ }),
  ).toBeVisible()
  await vi.waitFor(() =>
    expect(screen.getByTestId('onei-idle').querySelector('[data-scene]')).toBeTruthy(),
  )
  draw.mockRestore()
})

test('shows pictures of the library when that is chosen, on the TV screen too', async () => {
  const decode = vi.fn(() => Promise.resolve())
  HTMLImageElement.prototype.decode = decode
  window.localStorage.setItem(ONEI_IDLE_STORAGE_KEY, 'art')
  renderAt('/big-picture')
  await act(() => vi.advanceTimersByTimeAsync(1100))
  expect(screen.getByTestId('art-idle')).toHaveTextContent('Harbor')
  fireEvent.keyDown(window, { key: 'a' })
  expect(screen.queryByTestId('art-idle')).toBeNull()
})

test('the TV screen keeps its shelves unless pictures were chosen', () => {
  renderAt('/big-picture')
  act(() => {
    vi.advanceTimersByTime(5000)
  })
  expect(screen.queryByTestId('onei-idle')).toBeNull()
})
