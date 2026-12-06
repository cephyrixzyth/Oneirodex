import { createRoot } from 'react-dom/client'
import { installThemeFavicon } from '@oneirodex/ui'
import { AuthApp } from './AuthApp'
import './auth-pilot.css'

const root = document.getElementById('member-auth-root')
installThemeFavicon()
if (root) createRoot(root).render(<AuthApp />)
