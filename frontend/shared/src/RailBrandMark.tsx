import { useId } from 'react'
import './railBrandMark.css'

export const DEFAULT_RAIL_LOGO_URL = '/discover'

export function RailBrandMark() {
  const face = useId()
  const silhouette = 'M13 53V36C13 24 21 17 32 17C43 17 51 24 51 36V53Z'
  return (
    <svg className="od-rail__mark od-rail-mascot" viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <mask id={face} maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
          <path d={silhouette} fill="white" />
          <path
            className="od-rail-mascot__closed-eyes"
            d="M19 34Q23.5 38.5 28 34M36 34Q40.5 38.5 45 34"
            fill="none"
            stroke="black"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <g className="od-rail-mascot__open-eyes" fill="black">
            <ellipse cx="23.5" cy="34" rx="2.8" ry="3.8" />
            <ellipse cx="40.5" cy="34" rx="2.8" ry="3.8" />
          </g>
          <path
            className="od-rail-mascot__closed-mouth"
            d="M22 44H42L39.5 47.5L37 44.6L34.5 47.5L32 44.6L29.5 47.5L27 44.6L24.5 47.5Z"
            fill="black"
          />
          <path
            className="od-rail-mascot__open-mouth"
            d="M22 42H26L28.5 45L31 42H33L35.5 45L38 42H42C41 48 37 51 32 51C27 51 23 48 22 42Z"
            fill="black"
          />
        </mask>
      </defs>
      <path
        d="M21 22L22.5 9L29 18.5ZM28.5 18L33 5.5L37.5 18ZM35 18.5L41.5 9L43 22Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
        opacity="0.72"
      />
      <path d={silhouette} fill="currentColor" mask={`url(#${face})`} />
      <rect x="10" y="51.5" width="44" height="3.6" rx="1.8" fill="currentColor" opacity="0.6" />
    </svg>
  )
}
