import React from 'react'
import { ThemeContext, getComponentTheme} from '../useTheme.js'
import { Link } from 'react-router'
import { logoTheme } from './Logo.theme'
import { MountContext } from '../mountContext'
import { resolveMountPath } from '../../utils/mountPath'

export default function LogoComp (props) {
  const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {};

  const theme = getComponentTheme(themeFromContext, 'logo', props.activeStyle)//{...themeFromContext, logo: {...logoTheme, ...(themeFromContext.logo || {})}};

  // no linkPath: the pattern's own home (the mount it is rendered under), else the site root
  const { baseUrl } = React.useContext(MountContext) || {};
  const to = theme?.linkPath || resolveMountPath('/', baseUrl) || '/';

  return (
    <Link to={to} className={theme?.logoWrapper}>
      {theme?.img ?
        <div className={theme?.imgWrapper}>
          <img className={theme?.imgClass} src={theme?.img} />
        </div> :
        <div className={theme?.logoAltImg} />
      }
      {theme?.title && <div className={theme?.titleWrapper}>{theme?.title}</div> }
    </Link>
  )
}
