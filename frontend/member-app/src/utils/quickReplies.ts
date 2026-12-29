/** Ready-made chat replies of this device, for a couch without a keyboard. */
const KEY = 'od.chat.replies'
const LONGEST = 200
const MOST = 12

export const STARTING_REPLIES = [
  'On my way!',
  'Give me five minutes',
  'Want to play?',
  'Can’t right now, later?',
  'Good game!',
  'Your pick tonight',
]

export function readReplies(): string[] {
  try {
    const kept = JSON.parse(window.localStorage.getItem(KEY) || 'null')
    if (!Array.isArray(kept)) return STARTING_REPLIES
    return kept.filter((reply) => typeof reply === 'string' && reply).slice(0, MOST)
  } catch {
    return STARTING_REPLIES
  }
}

export function keepReplies(replies: string[]): string[] {
  const list = [...new Set(replies.map((reply) => reply.trim().slice(0, LONGEST)).filter(Boolean))]
  // The newest stay when the list is full.
  const kept = list.slice(-MOST)
  try {
    window.localStorage.setItem(KEY, JSON.stringify(kept))
  } catch {
    /* They last until the page closes. */
  }
  return kept
}
