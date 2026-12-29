import { useState, type RefObject } from 'react'
import { Button } from '@oneirodex/ui'
import { keepReplies, readReplies, STARTING_REPLIES } from '../../utils/quickReplies'
import './QuickReplies.css'

/** Ready-made replies above the message box. Big Picture sends the same list. */
export function QuickReplies({
  body,
  onPick,
  composerRef,
}: {
  body: string
  onPick: (text: string) => void
  composerRef: RefObject<HTMLTextAreaElement | null>
}) {
  const [replies, setReplies] = useState(readReplies)
  const [editing, setEditing] = useState(false)
  const typed = body.trim()
  const known = replies.includes(typed)
  return (
    <details className="od-quick-replies">
      <summary>Ready-made replies</summary>
      <div className="od-quick-replies__list">
        {replies.map((reply) => (
          <Button
            key={reply}
            size="sm"
            variant="ghost"
            aria-label={editing ? `Remove “${reply}”` : undefined}
            onClick={() => {
              if (editing) {
                setReplies(keepReplies(replies.filter((entry) => entry !== reply)))
                return
              }
              onPick(typed ? `${typed} ${reply}` : reply)
              composerRef.current?.focus()
            }}
          >
            {editing ? `× ${reply}` : reply}
          </Button>
        ))}
        {typed && !known ? (
          <Button size="sm" onClick={() => setReplies(keepReplies([...replies, typed]))}>
            Keep what I typed
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => setEditing((on) => !on)}>
          {editing ? 'Done' : 'Edit the list'}
        </Button>
        {editing ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setReplies(keepReplies(STARTING_REPLIES))}
          >
            Start over
          </Button>
        ) : null}
      </div>
    </details>
  )
}
