import { useEffect, useState } from 'react'
import logoDefault   from '../assets/logos/assigna-default.png'
import logoCcsOrange from '../assets/logos/assigna-ccs-orange.png'
import logoCeasBlue  from '../assets/logos/assigna-ceas-blue.png'
import logoChtmPink  from '../assets/logos/assigna-chtm-pink.png'
import logoCahsRed   from '../assets/logos/assigna-cahs-red.png'
import logoCbaYellow from '../assets/logos/assigna-cba-yellow.png'
import logoBlue      from '../assets/logos/assigna-blue.png'
import logoPurple    from '../assets/logos/assigna-purple.png'
import logoRose      from '../assets/logos/assigna-rose.png'
import logoAmber     from '../assets/logos/assigna-amber.png'
import logoTeal      from '../assets/logos/assigna-teal.png'
import logoIndigo    from '../assets/logos/assigna-indigo.png'
import logoCrimson   from '../assets/logos/assigna-crimson.png'
import logoSlate     from '../assets/logos/assigna-slate.png'

export const THEME_LOGOS = {
  default:      logoDefault,
  'ccs-orange': logoCcsOrange,
  'ceas-blue':  logoCeasBlue,
  'chtm-pink':  logoChtmPink,
  'cahs-red':   logoCahsRed,
  'cba-yellow': logoCbaYellow,
  blue:         logoBlue,
  purple:       logoPurple,
  rose:         logoRose,
  amber:        logoAmber,
  teal:         logoTeal,
  indigo:       logoIndigo,
  crimson:      logoCrimson,
  slate:        logoSlate,
}

export function getLogoForTheme(themeId) {
  return THEME_LOGOS[themeId || 'default'] || logoDefault
}

/**
 * Reactively returns the custom-colored Assigna logo PNG for the currently
 * active `data-theme`, updating live without refresh.
 */
export function useThemeLogo() {
  const [theme, setTheme] = useState(
    () => document.documentElement.getAttribute('data-theme') || 'default'
  )

  useEffect(() => {
    const root = document.documentElement
    const sync = () => setTheme(root.getAttribute('data-theme') || 'default')
    sync()
    const obs = new MutationObserver(sync)
    obs.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])

  return getLogoForTheme(theme)
}
