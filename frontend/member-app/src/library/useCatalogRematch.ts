import { useState } from 'react'
import { queueCatalogRematch } from '../api/batchActions'

export function useCatalogRematch(selectedIds: ReadonlySet<string>) {
  const [rematchBusy, setRematchBusy] = useState(false)
  const [rematchNotice, setRematchNotice] = useState('')

  async function queueSelectedForRematch() {
    setRematchBusy(true)
    setRematchNotice('')
    let queued = 0
    let skipped = 0
    try {
      const ids = [...selectedIds]
      for (let index = 0; index < ids.length; index += 100) {
        const data = await queueCatalogRematch(ids.slice(index, index + 100))
        queued += Number(data?.queued) || 0
        skipped += Number(data?.skipped) || 0
      }
      setRematchNotice(`Sent ${queued} to the scan queue. ${skipped} skipped.`)
    } catch (failure) {
      setRematchNotice(
        `Sent ${queued} to the scan queue. ${failure instanceof Error ? failure.message : 'Could not queue the remaining entries.'}`,
      )
    } finally {
      setRematchBusy(false)
    }
  }

  return { rematchBusy, rematchNotice, queueSelectedForRematch }
}
