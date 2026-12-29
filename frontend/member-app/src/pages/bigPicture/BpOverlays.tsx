import type { BpAction } from './bpTypes'

export interface GuideItem {
  id: string
  label: string
  detail?: string
  /** Something that is on or off; the row then says which. */
  checked?: boolean
}

/** The Guide: a side sheet opened from Menu / G, after the in-game quick panels. */
export function BpGuide({
  title,
  items,
  index,
  subtitle,
  onPick,
  register,
}: {
  title: string
  items: GuideItem[]
  index: number
  subtitle: string
  onPick: (id: string) => void
  register: (key: string, element: HTMLElement | null) => void
}) {
  return (
    <div className="od-bp__scrim">
      <aside className="od-bp__guide" role="dialog" aria-modal="true" aria-label={title}>
        <h2 className="od-bp__guide-title">{title}</h2>
        <p className="od-bp__guide-sub">{subtitle}</p>
        <div role="menu" aria-label={`${title} actions`}>
          {items.map((item, i) => (
            <button
              key={item.id}
              type="button"
              role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
              aria-checked={item.checked}
              className={`od-bp__guide-item${i === index ? ' is-focused' : ''}`}
              ref={(element) => register(`guide:${i}`, element)}
              tabIndex={i === index ? 0 : -1}
              onClick={() => onPick(item.id)}
            >
              <span>{item.label}</span>
              {item.checked === undefined ? null : <small>{item.checked ? 'On' : 'Off'}</small>}
              {item.detail ? <small>{item.detail}</small> : null}
            </button>
          ))}
        </div>
      </aside>
    </div>
  )
}

const MAP: Array<[string, string, string]> = [
  ['D-pad / left stick', 'Arrow keys', 'Move'],
  ['A / Cross', 'Enter', 'Open the game'],
  ['B / Circle', 'Esc', 'Back'],
  ['X / Square', 'D', 'Download'],
  ['Y / Triangle', 'F', 'Friends'],
  ['LB / RB', 'Q / E', 'Switch tabs'],
  ['LT / RT', 'Page Up / Down', 'Jump a letter (A–Z shelves)'],
  ['Left stick press', 'S', 'Sort and filter'],
  ['Menu / Options', 'G', 'Guide'],
  ['View / Create', '?', 'This map'],
]

/** PAD-HELP: the same map as the Help page, on screen and dismissible. */
export function BpControllerMap({ onClose }: { onClose: () => void }) {
  return (
    <div className="od-bp__scrim">
      <div className="od-bp__map" role="dialog" aria-modal="true" aria-label="Controller map">
        <h2>Controller map</h2>
        <table>
          <thead>
            <tr>
              <th scope="col">Controller</th>
              <th scope="col">Keyboard</th>
              <th scope="col">Does</th>
            </tr>
          </thead>
          <tbody>
            {MAP.map(([pad, key, does]) => (
              <tr key={does}>
                <td>{pad}</td>
                <td>
                  <kbd>{key}</kbd>
                </td>
                <td>{does}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <button
          type="button"
          className="od-bp__btn od-bp__btn--primary"
          onClick={onClose}
          autoFocus
        >
          Close
        </button>
      </div>
    </div>
  )
}

export const SEARCH_KEYS = [
  ...'abcdefghijklm',
  ...'nopqrstuvwxyz',
  ...'1234567890',
  'space',
  'del',
  'clear',
]
export const SEARCH_COLS = 13

/** On-screen keyboard: a 13 by 3 grid a pad can reach without a text field. */
export function BpKeyboard({
  query,
  index,
  focused,
  onKey,
  register,
}: {
  query: string
  index: number
  focused: boolean
  onKey: (key: string) => void
  register: (key: string, element: HTMLElement | null) => void
}) {
  return (
    <div className="od-bp__keyboard">
      <div className="od-bp__query" role="status" aria-label="Search text">
        {query || <span className="od-bp__query-hint">Type a game name</span>}
        <span className="od-bp__caret" aria-hidden="true" />
      </div>
      <div className="od-bp__keys" role="group" aria-label="On-screen keyboard">
        {SEARCH_KEYS.map((key, i) => (
          <button
            key={key}
            type="button"
            className={`od-bp__key od-bp__key--${key.length > 1 ? key : 'char'}${
              focused && i === index ? ' is-focused' : ''
            }`}
            ref={(element) => register(`key:${i}`, element)}
            tabIndex={focused && i === index ? 0 : -1}
            aria-label={
              key === 'del' ? 'Delete' : key === 'clear' ? 'Clear' : key === 'space' ? 'Space' : key
            }
            onClick={() => onKey(key)}
          >
            {key === 'del' ? '⌫' : key === 'clear' ? 'Clear' : key === 'space' ? 'Space' : key}
          </button>
        ))}
      </div>
    </div>
  )
}

const HINTS: Record<string, Array<[string, string]>> = {
  rows: [
    ['A', 'Open'],
    ['X', 'Download'],
    ['Y', 'Friends'],
    ['☰', 'Guide'],
    ['LB RB', 'Tabs'],
  ],
  system: [
    ['A', 'Show games'],
    ['☰', 'Guide'],
    ['LB RB', 'Tabs'],
  ],
  az: [
    ['A', 'Open'],
    ['X', 'Download'],
    ['LT RT', 'Letter'],
    ['☰', 'Guide'],
  ],
  tabs: [
    ['◀ ▶', 'Tabs'],
    ['▼', 'Shelves'],
    ['☰', 'Guide'],
  ],
  keys: [
    ['A', 'Type'],
    ['▼', 'Results'],
    ['☰', 'Guide'],
  ],
  guide: [['A', 'Select']],
}

/** Bottom button legend; changes with what has focus so it never lies. */
export function BpLegend({
  mode,
  kid,
  onAction,
}: {
  mode: keyof typeof HINTS
  kid: boolean
  onAction: (action: BpAction) => void
}) {
  const hints = HINTS[mode].filter(([button]) => !(kid && button === 'X'))
  return (
    <footer className="od-bp__legend" aria-label="Controls">
      {hints.map(([button, label]) => (
        <span key={label} className="od-bp__hint">
          <b className={`od-bp__glyph od-bp__glyph--${button.length === 1 ? button : 'wide'}`}>
            {button}
          </b>
          {label}
        </span>
      ))}
      <span className="od-bp__legend-gap" />
      <button
        type="button"
        className="od-bp__hint od-bp__hint--btn"
        onClick={() => onAction('controls')}
      >
        <b className="od-bp__glyph od-bp__glyph--wide">⧉</b>Controls
      </button>
      <span className="od-bp__hint">
        <b className="od-bp__glyph od-bp__glyph--B">B</b>
        {mode === 'guide' ? 'Close' : 'Back'}
      </span>
    </footer>
  )
}
