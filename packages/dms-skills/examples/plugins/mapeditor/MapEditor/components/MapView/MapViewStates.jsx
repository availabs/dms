/* eslint-disable react/prop-types -- the plugin declares no PropTypes (props are documented beside each component) */
// The Map View's whole-page states (design: mapeditor-view.html, state reference): the map doesn't exist, and the
// viewer has no View on it (signed out: sign in; signed in: ask for access).
import React from "react"
import { Link, useLocation } from "react-router"
import { ThemeContext } from "~/dms/packages/dms/src"
import { MapEditorContext } from "../../../context"
import { mapViewTheme } from "./MapView.theme"
import { mapAudience, joinNames } from "./mapView"

export function MapNotFound() {
  const { baseUrl } = React.useContext(MapEditorContext) || {};
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };
  return (
    <div className={t.stateSurface}>
      <div className={t.stateCard}>
        <Icon icon='Map' className={t.stateIcon} />
        <p className={t.stateTitle}>This map doesn&rsquo;t exist</p>
        <p className={t.stateText}>It may have been deleted, or the link is incomplete.</p>
        <Link to={baseUrl || '/'} className={t.stateAction}>browse maps</Link>
      </div>
    </div>
  );
}

// `mapAuthPermissions` is absent when the server didn't return the map at all.
export function MapNoAccess({ signedIn, mapAuthPermissions }) {
  const { authPermissions: patternAuthPermissions } = React.useContext(MapEditorContext) || {};
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };
  const { pathname, search } = useLocation();
  const { groups } = mapAudience({ patternAuthPermissions, mapAuthPermissions });
  const who = groups.length ? joinNames(groups) : 'specific people and groups';
  return (
    <div className={t.stateSurface}>
      <div className={t.stateCard}>
        <Icon icon='Lock' className={t.stateIcon} />
        {signedIn ? (
          <>
            <p className={t.stateTitle}>You don&rsquo;t have access to this map</p>
            <p className={t.stateText}>This map is shared with {who}. Ask whoever sent the link, or someone with Edit on it.</p>
          </>
        ) : (
          <>
            <p className={t.stateTitle}>Sign in to see this map</p>
            <p className={t.stateText}>This map is shared with {who}. If you&rsquo;re one of them, sign in; otherwise ask whoever sent the link.</p>
            <Link to='/auth/login' state={{ from: `${pathname}${search}` }} className={t.statePrimary}>sign in</Link>
          </>
        )}
      </div>
    </div>
  );
}
