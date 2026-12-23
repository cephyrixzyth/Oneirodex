import { apiFetch } from '@oneirodex/ui'
import {
  type RematchSkipReasons,
  addRematchSkips,
  confirmAction,
  rematchSkipText,
} from '@oneirodex/ui'
import { csrfHeaders, getJson, postJson } from '../api/adminApi'
import { deleteDuplicateFolder, folderDeleteBlocker } from './duplicateResolve'
import { parseLookupId } from './lookupId'
import { type UnmatchedRow, entryLabel } from './scanUnmatchedTypes'
import type { useScanUnmatchedData } from './useScanUnmatchedData'
export function useScanUnmatchedActions(data: ReturnType<typeof useScanUnmatchedData>) {
  const {
    setLoading,
    setError,
    setActionStatus,
    setBusyId,
    selectedIds,
    setSelectedIds,
    selectedRows,
    searchNames,
    setReloadKey,
    setSort,
  } = data

  async function runRowAction(row: UnmatchedRow, action: 'merge' | 'keep' | 'ignore') {
    setBusyId(row.id)
    setActionStatus('')
    try {
      await postJson(`/api/unmatched_folders/${encodeURIComponent(String(row.id))}/fix`, { action })
      setActionStatus(
        action === 'merge'
          ? 'Duplicate entry merged.'
          : action === 'keep'
            ? 'Entry returned to Unmatched.'
            : 'Entry ignored.',
      )
      setReloadKey((value) => value + 1)
    } catch (reason) {
      setError(reason)
    } finally {
      setBusyId(null)
    }
  }

  function toggleSelected(id: string | number) {
    setSelectedIds((current) => {
      const next = new Set(current)
      const key = String(id)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  async function runBatchAction(
    action: 'clear' | 'ignore_selected' | 'mark_kind' | 'merge' | 'keep' | 'ignore' | 'retry',
    kindValue?: string,
  ) {
    const ids = [...selectedIds]
    const selectedRowData = ids
      .map((id) => selectedRows.current.get(id))
      .filter((row): row is UnmatchedRow => Boolean(row))
    if (!ids.length) return
    if (
      action === 'clear' &&
      !(await confirmAction({
        title: `Clear ${ids.length} selected unmatched ${entryLabel(ids.length)}?`,
        body: 'This removes the database entries only; it does not delete files from storage.',
        confirmLabel: 'Clear selected',
        cancelLabel: 'Keep entries',
      }))
    )
      return
    if (
      action === 'ignore_selected' &&
      !(await confirmAction({
        title: `Ignore ${ids.length} selected ${entryLabel(ids.length)}?`,
        body: 'Ignored folders are skipped by later scans until you restore them.',
        confirmLabel: 'Ignore selected',
        cancelLabel: 'Keep entries',
        tone: 'neutral',
      }))
    )
      return
    setLoading(true)
    setActionStatus('')
    setError(null)
    try {
      const chunks: string[][] = []
      for (let index = 0; index < ids.length; index += 100)
        chunks.push(ids.slice(index, index + 100))
      if (action === 'retry') {
        let queued = 0
        let skipped = 0
        let reasons: RematchSkipReasons = {}
        const ready = new Set(ids)
        for (const row of selectedRowData) {
          const id = String(row.id)
          if (searchNames[id] !== undefined && !(await saveSearchName(row))) {
            ready.delete(id)
            skipped++
          }
        }
        for (const batch of chunks) {
          const ids = batch.filter((id) => ready.has(id))
          if (!ids.length) continue
          const result = await postJson('/api/unmatched_folders/recheck', { ids })
          queued += Number(result?.queued) || 0
          skipped += Number(result?.skipped) || 0
          reasons = addRematchSkips(reasons, result?.skipped_reasons)
        }
        setActionStatus(
          `Sent ${queued} to the scan queue. ${rematchSkipText(skipped, reasons)}`.trim(),
        )
      } else if (action === 'clear') {
        let cleared = 0
        for (const batch of chunks) {
          const result = await postJson('/api/unmatched_folders/batch/clear', { ids: batch })
          cleared += Number(result?.cleared) || 0
        }
        setActionStatus(`Cleared ${cleared} selected ${entryLabel(cleared)}.`)
      } else if (action === 'ignore_selected') {
        const eligible = selectedRowData.filter((row) => row.status !== 'Ignore')
        let ignored = 0
        // The endpoint toggles. A row ignored elsewhere since this list loaded
        // would be restored by one call, so a reply that is not "Ignore" is
        // toggled once more.
        const toggle = async (row: UnmatchedRow): Promise<string | null> => {
          const response = await apiFetch(
            `/toggle_ignore_status/${encodeURIComponent(String(row.id))}`,
            {
              method: 'POST',
              credentials: 'same-origin',
              headers: csrfHeaders({
                'Content-Type': 'application/json',
                'X-Requested-With': 'XMLHttpRequest',
              }),
              body: JSON.stringify({}),
            },
          )
          if (!response.ok) return null
          try {
            const data = (await response.json()) as { new_status?: unknown }
            return typeof data?.new_status === 'string' ? data.new_status : 'Ignore'
          } catch {
            return 'Ignore'
          }
        }
        for (let index = 0; index < eligible.length; index += 8) {
          const results = await Promise.all(
            eligible.slice(index, index + 8).map(async (row) => {
              const status = await toggle(row)
              if (status === null || status === 'Ignore') return status !== null
              return (await toggle(row)) === 'Ignore'
            }),
          )
          ignored += results.filter(Boolean).length
        }
        setActionStatus(`Ignored ${ignored} of ${eligible.length} selected entries.`)
      } else if (action === 'mark_kind' && kindValue) {
        let marked = 0
        for (const batch of chunks) {
          const result = await postJson('/api/unmatched_folders/batch/mark_kind', {
            ids: batch,
            item_kind: kindValue,
          })
          marked += Number(result?.marked) || 0
        }
        setActionStatus(`Marked ${marked} of ${ids.length} selected as ${kindValue}.`)
      } else {
        const duplicateIds = selectedRowData
          .filter((row) => row.status === 'Duplicate')
          .map((row) => String(row.id))
        if (!duplicateIds.length) {
          setActionStatus('Select duplicate rows for Merge, Keep, or Ignore.')
          return
        }
        let fixed = 0
        for (let index = 0; index < duplicateIds.length; index += 100) {
          const result = await postJson('/api/unmatched_folders/batch/fix', {
            ids: duplicateIds.slice(index, index + 100),
            action,
          })
          fixed += Number(result?.fixed) || 0
        }
        setActionStatus(`Duplicate ${action}: ${fixed} of ${duplicateIds.length}.`)
      }
      setSelectedIds(new Set())
      selectedRows.current.clear()
      setReloadKey((value) => value + 1)
    } catch (reason) {
      setError(reason)
    } finally {
      setLoading(false)
    }
  }

  async function clearRows(statusFilter: 'all' | 'Unmatched') {
    const label = statusFilter === 'all' ? 'all unmatched-folder entries' : 'all Unmatched entries'
    if (
      !(await confirmAction({
        title: `Clear ${label}?`,
        body: 'This removes the database entries only; it does not delete files from storage.',
        confirmLabel: 'Clear entries',
        cancelLabel: 'Keep entries',
      }))
    )
      return
    setLoading(true)
    setError(null)
    setActionStatus('')
    let cleared = 0
    try {
      while (true) {
        const params = new URLSearchParams({
          status: statusFilter,
          limit: '100',
          offset: '0',
          paginate: '1',
          include: 'columns',
        })
        const result = await getJson(`/api/unmatched_folders?${params}`)
        const ids = Array.isArray(result?.items)
          ? result.items.map((row: UnmatchedRow) => String(row.id))
          : []
        if (!ids.length) break
        const batch = await postJson('/api/unmatched_folders/batch/clear', { ids })
        const removed = Number(batch?.cleared) || 0
        if (!removed)
          throw new Error('No entries were cleared; stopping to avoid repeating the request.')
        cleared += removed
      }
      setSelectedIds(new Set())
      selectedRows.current.clear()
      setActionStatus(`Cleared ${cleared} ${entryLabel(cleared)}. Storage files were not changed.`)
      setReloadKey((value) => value + 1)
    } catch (reason) {
      setError(reason)
    } finally {
      setLoading(false)
    }
  }

  async function toggleIgnore(row: UnmatchedRow, rowMenu: HTMLDetailsElement | null) {
    setBusyId(row.id)
    setError(null)
    try {
      const response = await apiFetch(
        `/toggle_ignore_status/${encodeURIComponent(String(row.id))}`,
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: csrfHeaders({
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          }),
          body: JSON.stringify({}),
        },
      )
      if (!response.ok) throw new Error('Unable to change the folder status.')
      const payload = await response.json()
      // Reflect the new row state, then close the disclosure so its changed
      // Ignore/Unignore action is not left open over the refreshed table.
      if (rowMenu) {
        rowMenu.open = false
        rowMenu.querySelector('summary')?.focus()
      }
      setActionStatus(payload?.data?.message || payload?.message || 'Folder status updated.')
      setReloadKey((value) => value + 1)
    } catch (reason) {
      setError(reason)
    } finally {
      setBusyId(null)
    }
  }

  async function markKind(row: UnmatchedRow, kindValue: string, label: string) {
    setBusyId(row.id)
    setError(null)
    try {
      await postJson(`/api/unmatched_folders/${encodeURIComponent(String(row.id))}/mark_kind`, {
        item_kind: kindValue,
        name: row.search_name || undefined,
      })
      setActionStatus(`Marked as ${label}.`)
      setReloadKey((value) => value + 1)
    } catch (reason) {
      setError(reason)
    } finally {
      setBusyId(null)
    }
  }

  async function saveSearchName(row: UnmatchedRow, draft?: string) {
    const id = String(row.id)
    const value = (
      draft ??
      searchNames[id] ??
      row.search_name ??
      row.folder_name ??
      row.folder_path?.split(/[\\/]/).filter(Boolean).at(-1) ??
      ''
    ).trim()
    if (!value) {
      setActionStatus('Enter a search name.')
      return false
    }
    const lookup = parseLookupId(value)
    if (lookup) {
      // Scans search by name, so a saved "steam:220" would never match anything.
      setActionStatus(
        `${lookup.label} is an ID, not a name. Open Fix search or Identify by ID or store to look it up.`,
      )
      return false
    }
    setBusyId(row.id)
    setError(null)
    try {
      await postJson(`/api/unmatched_folders/${encodeURIComponent(id)}/name`, {
        search_name: value,
        display_name: value,
      })
      setActionStatus('Search name saved. The folder on disk was not renamed.')
      setReloadKey((current) => current + 1)
      return true
    } catch (reason) {
      setError(reason)
      return false
    } finally {
      setBusyId(null)
    }
  }

  async function retryMatch(row: UnmatchedRow) {
    if (searchNames[String(row.id)] !== undefined && !(await saveSearchName(row))) return
    setBusyId(row.id)
    setError(null)
    try {
      const result = await postJson('/api/unmatched_folders/recheck', { ids: [String(row.id)] })
      setActionStatus(
        result?.queued
          ? 'Sent to the scan queue.'
          : result?.skipped_reasons?.unavailable
            ? 'This entry could not be queued: its folder is not reachable on disk.'
            : result?.skipped_reasons?.not_eligible
              ? 'This entry could not be queued: it is already resolved.'
              : 'This entry could not be queued.',
      )
      setReloadKey((value) => value + 1)
    } catch (reason) {
      setError(reason)
    } finally {
      setBusyId(null)
    }
  }

  async function placeUpdate(row: UnmatchedRow, targetName: string, gameUuid?: string) {
    if (!targetName.trim()) return false
    setBusyId(row.id)
    setError(null)
    try {
      const result = await postJson(
        `/api/unmatched_folders/${encodeURIComponent(String(row.id))}/place_update`,
        { game_root_name: targetName.trim(), game_uuid: gameUuid },
      )
      setActionStatus(
        result?.created_game_root
          ? `Created ${result.game_root_relative || result.game_root_name} and moved the update into it.`
          : `Moved the update into ${result.game_root_relative || result.game_root_name || targetName.trim()}.`,
      )
      setReloadKey((value) => value + 1)
      return true
    } catch (reason) {
      setError(reason)
      return false
    } finally {
      setBusyId(null)
    }
  }

  async function saveBadMatch(row: UnmatchedRow, reason: string) {
    let note: string | undefined
    if (reason === 'other') {
      const answer = window.prompt('What is wrong with this match?')
      if (answer === null || !answer.trim()) return
      note = answer.trim()
    }
    setBusyId(row.id)
    setError(null)
    try {
      await postJson(`/api/unmatched/${encodeURIComponent(String(row.id))}/bad_match`, {
        reason: reason || null,
        note,
      })
      setActionStatus(reason ? 'Bad-match feedback saved.' : 'Bad-match feedback cleared.')
      setReloadKey((value) => value + 1)
    } catch (cause) {
      setError(cause)
    } finally {
      setBusyId(null)
    }
  }

  async function deleteFolderFromDisk(row: UnmatchedRow) {
    const folderPath = String(row.folder_path || '')
    if (
      !(await confirmAction({
        title: 'Delete this folder from disk?',
        body: [folderPath, 'The folder and everything in it is deleted. This cannot be undone.'],
        confirmLabel: 'Delete from disk',
        cancelLabel: 'Keep folder',
      }))
    )
      return
    setBusyId(row.id)
    setError(null)
    try {
      const result = await postJson('/delete_folder', { folder_path: folderPath })
      setActionStatus(result?.message || 'Item deleted successfully. Database entry removed.')
      setReloadKey((value) => value + 1)
    } catch (reason) {
      const failure = reason as { status?: number; message?: string }
      if (
        failure.status === 404 &&
        /specified path does not exist/i.test(String(failure.message || ''))
      ) {
        setActionStatus('The path is already missing; its unmatched entry was removed.')
        setReloadKey((value) => value + 1)
      } else {
        setError(reason)
      }
    } finally {
      setBusyId(null)
    }
  }

  /**
   * Bulk "Delete duplicates from disk": deletes the selected Duplicate folders
   * one at a time, each in favour of its library copy. Rows whose library copy
   * is unknown or shares files with the folder are skipped, and the server
   * re-checks every row before it deletes anything.
   */
  async function deleteSelectedDuplicates() {
    const rows = [...selectedIds]
      .map((id) => selectedRows.current.get(id))
      .filter((row): row is UnmatchedRow => Boolean(row) && row?.status === 'Duplicate')
    if (!rows.length) {
      setActionStatus('Select duplicate rows to delete.')
      return
    }
    const deletable = rows.filter((row) => !folderDeleteBlocker(row))
    const skipped = rows.length - deletable.length
    if (!deletable.length) {
      setActionStatus(
        'None of the selected duplicates can be deleted safely: their library copy is unknown or shares the same files.',
      )
      return
    }
    const ok = await confirmAction({
      title: `Delete ${deletable.length} duplicate ${deletable.length === 1 ? 'folder' : 'folders'} from disk?`,
      body: [
        'The library copy of each game is kept. Only the duplicate folders are deleted, and this cannot be undone.',
        ...(skipped
          ? [
              `${skipped} selected ${entryLabel(skipped)} will be skipped because the library copy is unknown or shares the same files.`,
            ]
          : []),
      ],
      confirmLabel: `Delete ${deletable.length} ${deletable.length === 1 ? 'folder' : 'folders'}`,
      tone: 'danger',
    })
    if (!ok) return
    setLoading(true)
    setError(null)
    setActionStatus('')
    let deleted = 0
    const failures: string[] = []
    for (const row of deletable) {
      try {
        await deleteDuplicateFolder(row)
        deleted += 1
      } catch (reason) {
        const failure = reason as { message?: string }
        failures.push(`${row.folder_path}: ${failure?.message || 'failed'}`)
      }
    }
    const parts = [`Deleted ${deleted} of ${deletable.length} duplicate folders.`]
    if (skipped) parts.push(`Skipped ${skipped}.`)
    if (failures.length) parts.push(`Failed ${failures.length}: ${failures.slice(0, 3).join('; ')}`)
    setActionStatus(parts.join(' '))
    setSelectedIds(new Set())
    selectedRows.current.clear()
    setReloadKey((value) => value + 1)
    setLoading(false)
  }

  function toggleSort(key: typeof data.sort.key) {
    setSort((current) => ({ key, dir: current.key === key ? (current.dir === 1 ? -1 : 1) : 1 }))
  }
  return {
    runRowAction,
    toggleSelected,
    runBatchAction,
    clearRows,
    toggleIgnore,
    markKind,
    saveSearchName,
    retryMatch,
    placeUpdate,
    saveBadMatch,
    deleteFolderFromDisk,
    deleteSelectedDuplicates,
    toggleSort,
  }
}
