import type { ReactNode } from 'react'
import { copyText } from '../copyText.js'

/** One value to type into another device, with a button that copies it. */
export function CopyValue({ label, value }: { label: string; value: string }): ReactNode {
  return (
    <div className="od-acct__row">
      <div className="od-acct__row-main">
        <p className="od-acct__row-sub">{label}</p>
        <code className="od-acct__link">{value}</code>
      </div>
      <button
        type="button"
        className="od-cbtn"
        aria-label={`Copy ${label.toLowerCase()}`}
        onClick={() => copyText(value)}
      >
        Copy
      </button>
    </div>
  )
}
