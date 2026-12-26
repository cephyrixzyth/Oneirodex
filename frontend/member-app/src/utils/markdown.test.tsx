import { render, screen } from '@testing-library/react'
import { Markdown } from './markdown'

test('shows headings, lists, tables and code, and joins wrapped lines', () => {
  const { container } = render(
    <Markdown
      text={[
        '# Chapter 1',
        'Go **left**',
        'then `jump`.',
        '',
        '3. Take the key',
        '4. Open the',
        '   door',
        '',
        '| Item | Place |',
        '|---|---|',
        '```',
        '<map>',
        '```',
        '> Careful',
      ].join('\r\n')}
    />,
  )
  expect(screen.getByRole('heading', { level: 3, name: 'Chapter 1' })).toBeInTheDocument()
  expect(container.querySelector('p')).toHaveTextContent('Go left then jump.')
  expect(container.querySelector('ol')).toHaveAttribute('start', '3')
  expect(screen.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
    'Take the key',
    'Open the door',
  ])
  expect([...container.querySelectorAll('pre')].map((node) => node.textContent)).toEqual([
    '| Item | Place |\n|---|---|',
    '<map>',
  ])
  expect(container.querySelector('blockquote')).toHaveTextContent('Careful')
})

test('nothing in a file runs: tags are text and only web links go anywhere', () => {
  const { container } = render(
    <Markdown
      text={'<img src=x onerror=alert(1)> [bad](javascript:alert) [ok](https://a.test/)'}
    />,
  )
  expect(container.querySelector('img')).toBeNull()
  expect(container).toHaveTextContent('<img src=x onerror=alert(1)> bad ok')
  expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
    'https://a.test/',
  ])
})
