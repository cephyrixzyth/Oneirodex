import type { ArcadeCheck } from '../api/arcade'

const MARKS = { good: 'Fine: ', warn: 'Maybe: ', bad: 'Problem: ' }

export function CheckList({ checks }: { checks: ArcadeCheck[] }) {
  return (
    <ul className="od-arcade__checks">
      {checks.map(({ state, title, help }) => (
        <li key={title} data-state={state}>
          <strong>{MARKS[state]}</strong>
          {title}
          {help && state !== 'good' ? <p>{help}</p> : null}
        </li>
      ))}
    </ul>
  )
}
