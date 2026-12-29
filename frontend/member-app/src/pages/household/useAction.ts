import { useState } from 'react'

/** One thing at a time: runs it, keeps what went wrong, and refreshes the page either way. */
export function useAction(reload: () => unknown) {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<unknown>(null)

  async function run(work: () => Promise<unknown>) {
    setBusy(true)
    setFailure(null)
    try {
      await work()
      return true
    } catch (err) {
      setFailure(err)
      return false
    } finally {
      // Somebody else may have changed it, which can also be why it failed.
      await reload()
      setBusy(false)
    }
  }

  return { busy, failure, run }
}
