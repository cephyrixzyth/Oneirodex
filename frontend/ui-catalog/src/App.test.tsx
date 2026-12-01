import { fireEvent, render, screen, within } from '@testing-library/react'
import { App } from './App'

const packs = Object.values(
  import.meta.glob<{ id: string; name: string; icons: Record<string, string> }>(
    '../../../oneirodex/setup/icon_themes/*/manifest.json',
    { eager: true, import: 'default' },
  ),
)

describe('UI catalog', () => {
  it('renders shared exports, real icon entries, and the shared filter specimen', () => {
    render(<App />)
    expect(screen.getByRole('heading', { name: 'UI catalog' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Rail icons' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Theme pack drawings' })).toBeInTheDocument()
    expect(
      screen.getByText(
        /other packs draw their 17 declared icons; every other shared glyph keeps its standard outline shape/i,
      ),
    ).toBeInTheDocument()
    expect(screen.getAllByText('Shared drawing · all eras').length).toBeGreaterThan(0)
    expect(screen.getByLabelText('discover era variants')).toBeInTheDocument()
    expect(screen.getAllByText('Pixel').length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: 'Applied filter example' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Filter shared exports' })).toBeInTheDocument()
    expect(screen.getByText('6 matching shared exports')).toHaveAttribute('role', 'status')
    expect(screen.getByRole('button', { name: 'Open modal preview' })).toHaveClass('od-btn')
  })

  it('renders installed theme-pack SVGs as inspectable accent masks', () => {
    const { container } = render(<App />)
    expect(container.querySelectorAll('.catalog__pack')).toHaveLength(packs.length)
    for (const pack of packs) {
      const panel = screen.getByText(pack.name, { selector: 'summary > span' }).closest('details')!
      const icons = Object.keys(pack.icons).sort()
      expect(
        within(panel).getByText(`${icons.length} shown · ${icons.length} declared`),
      ).toBeVisible()
      expect(
        Array.from(panel.querySelectorAll('article > code'), (key) => key.textContent),
      ).toEqual(icons)
      expect(panel.querySelectorAll('.catalog__pack-glyph')).toHaveLength(
        pack.id === 'outline' ? 0 : icons.length,
      )
      expect(panel.querySelectorAll('.catalog__pack-glyph-missing')).toHaveLength(0)
      expect(panel.open).toBe(pack.id === 'outline')
    }
    expect(screen.getByText('Outline')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Find an icon' }), {
      target: { value: 'plug' },
    })
    expect(
      [...container.querySelectorAll('.catalog__icon > code')].map((node) => node.textContent),
    ).toEqual(['integrations', 'plugins'])
    expect(screen.getByText('Aliases: plug')).toBeInTheDocument()
  })

  it('filters the shared export table and clears back to the applied all-results state', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Navigation' }))
    expect(screen.getByRole('button', { name: 'Navigation' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByText('1 matching shared exports')).toHaveAttribute('role', 'status')
    expect(screen.getByText('RailIcon')).toBeInTheDocument()
    expect(screen.queryByText('Button')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByText('6 matching shared exports')).toHaveAttribute('role', 'status')
    expect(screen.getByText('Button')).toBeInTheDocument()
  })

  it('offers a scoped light preview while keeping the dark palette as the initial theme', () => {
    render(<App />)
    const palette = screen.getByRole('main')
    expect(palette).toHaveClass('catalog--dark')
    fireEvent.click(screen.getByRole('button', { name: 'Light' }))
    expect(palette).toHaveClass('catalog--light')
    expect(palette.style.colorScheme).toBe('light')
    expect(palette.style.getPropertyValue('--od-accent')).toMatch(/^rgb\(/)
    expect(palette.style.getPropertyValue('--od-focus-ring')).toMatch(/^rgb\(/)
  })
})
