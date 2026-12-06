import { ServerFolderBrowser } from './ServerFolderBrowser'

export function OpenPathModal({
  open,
  path = '',
  label = 'Folder',
  matchReason,
  onClose,
}: {
  open: boolean
  path?: string
  label?: string
  matchReason?: string
  onClose?: () => void
}) {
  return (
    <ServerFolderBrowser
      open={open && Boolean(path)}
      title={label}
      matchReason={matchReason}
      absoluteStart={path}
      onClose={() => onClose?.()}
    />
  )
}
