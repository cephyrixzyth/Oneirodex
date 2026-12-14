import type { ComponentProps } from 'react'
import { ServerFolderBrowser as SharedServerFolderBrowser } from '@oneirodex/ui'
import { getJson } from '../api/adminApi'

export type { ServerFolderRoot, ServerFolderSelection } from '@oneirodex/ui'

/**
 * The shared server folder picker, reading through the admin fetch helper so
 * an expired session sends the operator back to sign in.
 */
export function ServerFolderBrowser(props: ComponentProps<typeof SharedServerFolderBrowser>) {
  return <SharedServerFolderBrowser loadJson={getJson} {...props} />
}
