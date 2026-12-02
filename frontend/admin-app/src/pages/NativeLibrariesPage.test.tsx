import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NativeLibrariesPage } from './NativeLibrariesPage'

vi.mock('../components/Page', () => ({
  Page: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
vi.mock('../components/LibrariesPanel', () => ({
  LibrariesPanel: ({
    managementActions,
    children,
  }: {
    managementActions?: React.ReactNode
    children?: React.ReactNode
  }) => (
    <div data-testid="libraries-panel">
      {managementActions}
      {children}
    </div>
  ),
}))
vi.mock('../components/LibraryDoctorPanel', () => ({
  LibraryDoctorPanel: () => <div data-testid="doctor-panel" />,
}))
vi.mock('../components/RenameGamePanel', () => ({
  RenameGamePanel: () => <div data-testid="rename-panel" />,
}))
vi.mock('../components/LibraryFreshnessPanel', () => ({
  LibraryFreshnessPanel: () => <div data-testid="freshness-panel" />,
}))
vi.mock('../hooks/useLibraryRefreshAll', () => ({
  useLibraryRefreshAll: () => ({
    conflictOpen: false,
    refreshing: false,
    startRefreshAll: vi.fn(),
    onConflictChoose: vi.fn(),
    onConflictClose: vi.fn(),
  }),
}))
vi.mock('../components/ScanConflictModal', () => ({
  ScanConflictModal: () => null,
}))

describe('NativeLibrariesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('keeps the maintenance tools behind the Library tools menu', () => {
    render(
      <MemoryRouter>
        <NativeLibrariesPage />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('libraries-panel')).toBeInTheDocument()
    for (const id of ['doctor-panel', 'rename-panel', 'freshness-panel']) {
      expect(screen.queryByTestId(id)).toBeNull()
    }
    expect(screen.getByRole('button', { name: 'Scan all' })).toBeInTheDocument()
  })

  it.each([
    ['Tidy folder names', 'doctor-panel'],
    ['Rename one game', 'rename-panel'],
    ['Check for updates', 'freshness-panel'],
  ])('Library tools → %s opens that tool and Close tool hides it', (item, id) => {
    render(
      <MemoryRouter>
        <NativeLibrariesPage />
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Library tools' }))
    fireEvent.click(screen.getByRole('menuitem', { name: item }))
    expect(screen.getByTestId(id)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close tool' }))
    expect(screen.queryByTestId(id)).toBeNull()
  })
})
