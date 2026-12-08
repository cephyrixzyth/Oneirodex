import { FALLBACK_ASSETS } from './artStudioModel'
import { CollapsibleAdminCard } from '../../components/CollapsibleAdminCard'

/** The two placeholder assets with a cache-busted preview of each. */
export function ArtStudioFallbacks({ fallbackBust }: { fallbackBust: number }) {
  return (
    <CollapsibleAdminCard title="Current library defaults" className="od-art-studio-fallbacks">
      <p className="od-admin-lede">Refresh the member page to see the latest default covers.</p>
      <div className="od-art-studio-fallbacks__grid">
        {FALLBACK_ASSETS.map((asset) => (
          <figure key={asset.key} className="od-art-studio-fallbacks__card">
            <img
              src={`${asset.path}?v=${fallbackBust}`}
              alt={asset.label}
              onError={(e) => {
                e.currentTarget.style.visibility = 'hidden'
              }}
            />
            <figcaption>
              <strong>{asset.label}</strong>
              <span>{asset.hint}</span>
            </figcaption>
          </figure>
        ))}
      </div>
    </CollapsibleAdminCard>
  )
}
