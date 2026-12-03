import { Page } from '../components/Page'
import { RetroAchievementsPanel } from '../components/RetroAchievementsPanel'
import { RetroAchievementsSettingsPanel } from '../components/RetroAchievementsSettingsPanel'

/**
 * RetroAchievements in one place. It used to be split between an Emulators
 * tab (status and ROM matching) and the Integrations hub (credentials).
 */
export function AchievementsPage() {
  return (
    <Page
      title="Achievements"
      lede="Connect RetroAchievements and match cartridge ROMs to their achievement sets."
    >
      <RetroAchievementsSettingsPanel />
      <RetroAchievementsPanel />
    </Page>
  )
}
