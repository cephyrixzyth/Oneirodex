import { useEffect } from 'react'

/** Name the browser tab after the page, so several open tabs can be told apart. */
export function useDocumentTitle(title: string | null | undefined, enabled = true) {
  useEffect(() => {
    if (enabled) document.title = title ? `${title} · Oneirodex` : 'Oneirodex'
  }, [title, enabled])
}
