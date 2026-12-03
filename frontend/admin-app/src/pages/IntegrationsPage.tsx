import { Navigate, useLocation } from 'react-router-dom'

/**
 * The Integrations hub is retired (admin regroup V1). Its catalogue moved into
 * the rail under Connections and Members; its panels now live on the pages
 * that own them. Old links, fragment included, land on the new home.
 */
const ARTWORK = '/admin/igdb_settings#artwork'
const PROVIDERS = '/admin/igdb_settings#providers'
const FRAGMENT_HOMES: Record<string, string> = {
  // Includes every fragment the backend provider inventory links to.
  igdb: '/admin/igdb_settings',
  metadata: '/admin/igdb_settings',
  artwork: ARTWORK,
  'metadata-providers': ARTWORK,
  steamgriddb: ARTWORK,
  giantbomb: ARTWORK,
  hltb: ARTWORK,
  mobygames: ARTWORK,
  thegamesdb: ARTWORK,
  ownership: '/admin/ownership',
  // The Meta Quest store search switch is a metadata provider, not a store link.
  meta_quest: ARTWORK,
  stores: '/admin/ownership',
  community: '/admin/chat_emoji#community',
  oidc: '/admin/integrations/oidc',
  email: '/admin/smtp_settings',
  messaging: '/admin/smtp_settings',
  indexers: '/admin/arr',
  acquire: '/admin/arr',
  // No settings page of their own (env flags): their status row.
  mods: PROVIDERS,
  notify: PROVIDERS,
  providers: PROVIDERS,
}

export function integrationsHome(hash: string) {
  return FRAGMENT_HOMES[hash.replace(/^#/, '')] || '/admin/igdb_settings'
}

export function IntegrationsPage() {
  const { hash } = useLocation()
  return <Navigate replace to={integrationsHome(hash)} />
}
