import { render, screen, fireEvent } from '@testing-library/react'
import { vi } from 'vitest'
import { LightingDeviceFields } from './LightingDeviceFields'
import type { LightingDraft } from './AmbientLightingPanel'

const BASE: LightingDraft = {
  enabled: true,
  provider: 'wled',
  hyperion_url: '',
  hyperion_token: '',
  hyperion_priority: 50,
  ambient_accent_color: '#ff8020',
  ha_url: '',
  ha_token: '',
  ha_light_entities: '',
  ha_play_scene: '',
  ha_stop_scene: '',
  wled_url: '',
  wled_play_preset: '',
  wled_stop_preset: '',
  openrgb_host: '',
  openrgb_play_profile: '',
  openrgb_stop_profile: '',
}

test('WLED shows its URL and presets', () => {
  const setDraft = vi.fn()
  render(<LightingDeviceFields draft={BASE} setDraft={setDraft} />)
  fireEvent.change(screen.getByLabelText('WLED URL'), { target: { value: 'http://10.0.0.9' } })
  expect(setDraft).toHaveBeenCalledWith(expect.objectContaining({ wled_url: 'http://10.0.0.9' }))
  expect(screen.getByLabelText('Preset while playing (optional)')).toBeInTheDocument()
})

test('OpenRGB asks for an address and profiles', () => {
  render(<LightingDeviceFields draft={{ ...BASE, provider: 'openrgb' }} setDraft={vi.fn()} />)
  expect(screen.getByLabelText('OpenRGB address')).toBeRequired()
  expect(screen.getByLabelText('Profile while playing')).toBeRequired()
  expect(screen.getByText(/SDK server in OpenRGB/)).toBeInTheDocument()
})
