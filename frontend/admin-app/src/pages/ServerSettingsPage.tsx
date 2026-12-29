import { BackupsPanel } from '../components/BackupsPanel'
import { CapturesFolderPanel } from '../components/CapturesFolderPanel'
import { DownloadPacePanel } from '../components/DownloadPacePanel'
import { HomeAssistantPanel } from '../components/HomeAssistantPanel'
import { MediaShelfPanel } from '../components/MediaShelfPanel'
import { WakeDevicesPanel } from '../components/WakeDevicesPanel'
import { LanCachePanel } from '../components/LanCachePanel'
import { Page } from '../components/Page'
import { ServerSettingsPanel } from '../components/ServerSettingsPanel'

export { SERVER_SETTING_GROUPS } from '../components/ServerSettingsPanel'

/**
 * System › Server: the switches that belong to the server itself. The rest of
 * the old Server settings form now sits on the page each switch affects
 * (SERVER_SETTING_HOMES), so this page only keeps what has no better home.
 */
export function ServerSettingsPage() {
  return (
    <Page
      title="Server"
      lede="The server address, diagnostics, disk deletion, download speed, database backups, Home Assistant, waking devices, the download cache, captures and the media server shelf."
    >
      <ServerSettingsPanel groups={['server']} title="Server settings" />
      <DownloadPacePanel />
      <BackupsPanel />
      <HomeAssistantPanel />
      <WakeDevicesPanel />
      <LanCachePanel />
      <CapturesFolderPanel />
      <MediaShelfPanel />
    </Page>
  )
}
