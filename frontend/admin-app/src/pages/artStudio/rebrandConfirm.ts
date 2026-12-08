import type { ConfirmRequest } from '@oneirodex/ui'

/** What Rebrand generated artwork replaces, and what it keeps. */
export const REBRAND_CONFIRM: ConfirmRequest = {
  title: 'Rebrand generated artwork?',
  body: [
    'Covers and images Oneirodex generated with default settings get the current title design.',
    'AI artwork and covers you customized in Art Studio (headline, subtitle, size or background) are kept.',
  ],
  confirmLabel: 'Rebrand artwork',
  tone: 'neutral',
}
