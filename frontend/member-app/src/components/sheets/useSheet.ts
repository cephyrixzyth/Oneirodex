import { useState } from 'react'

/** A file picked by the member: looked at first, and only read in after they agree. */
export function useSheet<T, Extra>(
  send: (csv: string, apply: boolean, extra: Extra) => Promise<T>,
  initial: Extra,
) {
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [extra, setExtra] = useState(initial)
  const [seen, setSeen] = useState<T | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(csv: string, apply: boolean, more: Extra) {
    setBusy(true)
    setError('')
    try {
      const answer = await send(csv, apply, more)
      setSeen(apply ? null : answer)
      return answer
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That file could not be read.')
      return null
    } finally {
      setBusy(false)
    }
  }

  return {
    seen,
    busy,
    error,
    extra,
    fileName,
    async pick(file: File | undefined) {
      if (!file) return
      setSeen(null)
      setFileName(file.name)
      setExtra(initial)
      const csv = await file.text()
      setText(csv)
      await run(csv, false, initial)
    },
    async change(more: Extra) {
      setExtra(more)
      await run(text, false, more)
    },
    apply: () => run(text, true, extra),
    cancel: () => {
      setSeen(null)
      setError('')
    },
  }
}
