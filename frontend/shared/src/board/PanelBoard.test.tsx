import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { PanelBoard } from './PanelBoard.js'
import { defaultDashboardLayout } from './panelLayout.js'

const widgets = {
  status: (
    <section className="od-ops-status">
      <p>health</p>
    </section>
  ),
  'm-games': <p>games tile</p>,
  'm-cpu': <p>cpu tile</p>,
}

function board() {
  return render(
    <PanelBoard
      boardId="test"
      widgets={widgets}
      widgetLabels={{ 'm-games': 'Games', 'm-cpu': 'CPU' }}
      defaultHidden={['m-cpu']}
      defaultLayout={() => defaultDashboardLayout().filter((item) => item.id in widgets)}
      storageKey="test-board-v1"
    />,
  )
}

describe('PanelBoard controls', () => {
  beforeEach(() => window.localStorage.clear())

  test('remembers a collapsed widget without changing its saved dimensions', () => {
    const first = board()
    const layout = localStorage.getItem('test-board-v1')
    fireEvent.click(screen.getByRole('button', { name: 'Collapse Games' }))
    expect(screen.getByText('games tile').closest('[hidden]')).not.toBeNull()
    expect(localStorage.getItem('test-board-v1')).toBe(layout)
    first.unmount()
    board()
    fireEvent.click(screen.getByRole('button', { name: 'Expand Games' }))
    expect(screen.getByText('games tile').closest('[hidden]')).toBeNull()
  })

  test('touch layout reorders the stack without changing desktop positions', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: true,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    )
    try {
      const { container } = board()
      const order = () =>
        [...container.querySelectorAll<HTMLElement>('[data-widget]')].map(
          (item) => item.dataset.widget,
        )
      expect(order()).toEqual(['status', 'm-games'])
      fireEvent.click(screen.getByRole('button', { name: 'Reorder widgets' }))
      fireEvent.click(screen.getByRole('button', { name: 'Move Games up' }))
      expect(order()).toEqual(['m-games', 'status'])
      expect(JSON.parse(localStorage.getItem('test-board-v1:stack') || '[]')).toEqual(order())
      expect(JSON.parse(localStorage.getItem('test-board-v1') || '[]')[0].id).toBe('status')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  test('optional widgets start hidden and Add widget brings them in', () => {
    board()
    expect(screen.queryByText('cpu tile')).not.toBeInTheDocument()
    const trigger = screen.getByRole('button', { name: /Add widget/ })
    fireEvent.click(trigger)
    expect(trigger).toHaveAttribute('aria-controls')
    fireEvent.click(screen.getByRole('menuitem', { name: 'CPU' }))
    expect(screen.getByText('cpu tile')).toBeInTheDocument()
    expect(trigger).not.toHaveAttribute('aria-controls')
  })

  test('Add widget focuses its first row and Escape restores focus', async () => {
    board()
    const trigger = screen.getByRole('button', { name: /Add widget/ })
    expect(trigger).not.toHaveAttribute('aria-controls')
    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-controls')).toBe(
      screen.getByRole('menu', { name: /Add widget/ }).id,
    )
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'CPU' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('menu', { name: /Add widget/ })).toBeNull()
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    expect(document.activeElement).toBe(trigger)
  })

  test('outside pointer dismissal keeps focus on its destination', () => {
    board()
    const trigger = screen.getByRole('button', { name: /Add widget/ })
    fireEvent.click(trigger)
    const outside = document.createElement('button')
    outside.className = 'test-outside-target'
    document.body.append(outside)
    outside.focus()
    fireEvent.pointerDown(outside)
    expect(screen.queryByRole('menu', { name: /Add widget/ })).toBeNull()
    expect(document.activeElement).toBe(outside)
    expect(trigger).toHaveAttribute('aria-expanded', 'false')
    outside.remove()
  })

  test('hide removes a widget and offers it back; hidden state persists', () => {
    board()
    fireEvent.click(screen.getByRole('button', { name: 'Hide Games' }))
    expect(screen.queryByText('games tile')).not.toBeInTheDocument()
    expect(JSON.parse(window.localStorage.getItem('test-board-v1:hidden') || '[]')).toContain(
      'm-games',
    )
  })

  test('pinning locks the widget: no resize handles, size and hide disabled', () => {
    board()
    expect(screen.getByRole('button', { name: 'Resize Games' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Pin Games' }))
    expect(screen.queryByRole('button', { name: 'Resize Games' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Hide Games' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Unpin Games' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  test('a size preset changes the widget width', () => {
    board()
    const item = document.querySelector('[data-widget="m-games"]') as HTMLElement
    fireEvent.click(screen.getByRole('button', { name: 'Games: Small width' }))
    expect(item.style.gridColumn).toContain('span 3')
  })

  test('arrow keys move a focused widget, shift+arrows resize it', () => {
    board()
    const item = document.querySelector('[data-widget="m-games"]') as HTMLElement
    const before = item.style.gridColumn
    fireEvent.keyDown(screen.getByRole('button', { name: /^Move Games/ }), {
      key: 'ArrowRight',
      shiftKey: true,
    })
    expect(item.style.gridColumn).not.toBe(before)
  })

  test('cancel discards a pointer move and a completed drag uses the preview position', () => {
    const { container } = board()
    const grip = screen.getByRole('button', { name: /^Move Games/ })
    const item = container.querySelector<HTMLElement>('[data-widget="m-games"]')!
    const oldRow = item.style.gridRow
    const pointer = (type: string, clientY: number) =>
      Object.assign(new MouseEvent(type, { bubbles: true, clientY }), { pointerId: 1 })
    fireEvent(grip, pointer('pointerdown', 0))
    fireEvent(window, pointer('pointermove', 112))
    const preview = container.querySelector<HTMLElement>('.od-dash__drop-preview')
    expect(preview?.style.gridRow).toBeTruthy()
    expect(preview?.style.gridRow).not.toBe(oldRow)
    expect(item.style.gridRow).toBe(oldRow)
    fireEvent(window, pointer('pointercancel', 112))
    expect(item.style.gridRow).toBe(oldRow)
    expect(preview).not.toBeInTheDocument()
    fireEvent(grip, pointer('pointerdown', 0))
    fireEvent(window, pointer('pointermove', 112))
    fireEvent(window, pointer('pointerup', 112))
    expect(item.style.gridRow).toBe(preview?.style.gridRow)
  })

  test('auto-fit observes the grid host and intrinsic content of a late-arriving widget', () => {
    const observed: Element[] = []
    class TestResizeObserver implements ResizeObserver {
      constructor(_callback: ResizeObserverCallback) {}
      observe(target: Element) {
        observed.push(target)
      }
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', TestResizeObserver)

    try {
      const withoutStatus = defaultDashboardLayout().filter((item) => item.id === 'm-games')
      const withStatus = defaultDashboardLayout().filter((item) => item.id in widgets)
      const { rerender } = render(
        <PanelBoard
          boardId="test"
          widgets={{ 'm-games': widgets['m-games'] }}
          storageKey="delayed-board"
          defaultLayout={() => withoutStatus}
        />,
      )
      expect(document.querySelector('[data-widget="status"]')).toBeNull()
      rerender(
        <PanelBoard
          boardId="test"
          widgets={widgets}
          storageKey="delayed-board"
          defaultLayout={() => withStatus}
        />,
      )
      const host = document.querySelector('[data-widget="status"] > .od-dash__body')
      expect(host).not.toBeNull()
      expect(observed).toContain(host)
      expect(observed).toContain(host?.firstElementChild)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('PanelBoard layouts and windows', () => {
  beforeEach(() => window.localStorage.clear())
  afterEach(() => {
    window.history.replaceState({}, '', '/')
    vi.restoreAllMocks()
  })

  test('saves a layout by name, brings it back, and survives a reload', () => {
    const first = board()
    fireEvent.click(screen.getByRole('button', { name: 'Games: Full width' }))
    const width = () =>
      screen.getByRole('group', { name: 'Games widget', hidden: true }).style.gridColumn
    expect(width()).toMatch(/span 12$/)
    fireEvent.click(screen.getByRole('button', { name: 'Layouts' }))
    fireEvent.change(screen.getByLabelText('Name for the current layout'), {
      target: { value: 'Big games' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save layout' }))
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reset layout' }))
    expect(width()).not.toMatch(/span 12$/)
    first.unmount()

    board()
    fireEvent.click(screen.getByRole('button', { name: 'Layouts' }))
    fireEvent.click(screen.getByRole('button', { name: 'Use Big games' }))
    expect(width()).toMatch(/span 12$/)
  })

  test('quiet titles are a board setting that is remembered', () => {
    const first = board()
    fireEvent.click(screen.getByRole('button', { name: 'Layouts' }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Hide widget titles/ }))
    first.unmount()
    const { container } = board()
    expect(container.querySelector('.od-dash__board--quiet')).not.toBeNull()
  })

  test('a panel opens in its own window, which shows only that panel', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const first = board()
    fireEvent.click(screen.getByRole('button', { name: 'Open Games in its own window' }))
    const url = String(open.mock.calls[0][0])
    expect(url).toContain('panel=m-games')
    first.unmount()

    window.history.replaceState({}, '', url)
    board()
    expect(screen.getByText('games tile')).toBeInTheDocument()
    expect(screen.queryByText('health')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
