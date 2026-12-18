/* eslint-disable react/prop-types -- the plugin declares no PropTypes (props are documented beside each component) */
// The Map View's bar (design: mapeditor-view.html; 32px, the editor bar's twin): maps link / name, category pills,
// updated, About, Share and, for someone with Edit on the map, Edit. About and Share are popovers.
import React from "react"
import { Link } from "react-router"
import { ThemeContext } from "~/dms/packages/dms/src"
import { catColor } from "~/dms/packages/dms/src/patterns/datasets/utils/categoryColors"
import { MapEditorContext } from "../../../context"
import { mapViewTheme } from "./MapView.theme"
import { MapViewContext, mapAudience, joinNames, viewQuery, shortDate, longDate, authorOf, useCopied } from "./mapView"

// A map's category paths as pills: the top level with its colour dot, then its subcategory.
export function CategoryPills({ categories, compact }) {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };
  const paths = (Array.isArray(categories) ? categories : []).filter(p => Array.isArray(p) && p[0]);
  return paths.map((path, i) => (
    <React.Fragment key={i}>
      <span className={compact ? t.categoryPillBar : t.categoryPill}>
        <span className={t.categoryDot} style={{ backgroundColor: catColor(path[0], t.categorySwatches) }} />{path[0]}
      </span>
      {path[1] && <span className={compact ? t.categoryPillSubBar : t.categoryPillSub}>{path[1]}</span>}
    </React.Fragment>
  ));
}

export function AboutPanel({ row, sources }) {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };
  const { state } = React.useContext(MapViewContext);
  const author = authorOf(row);
  const updated = longDate(row?.updated_at);
  return (
    <div className={t.about}>
      <p className={t.aboutTitle}>{state?.name || 'Untitled map'}</p>
      {state?.description && <p className={t.aboutText}>{state.description}</p>}
      {(state?.categories || []).length > 0 && (
        <div className={t.aboutCategories}><CategoryPills categories={state.categories} /></div>
      )}
      <dl className={t.aboutMeta}>
        {sources.length > 0 && (
          <>
            <dt className={t.aboutLabel}>sources</dt>
            <dd className={t.aboutValue}>{sources.map(s => <span key={s} className={t.aboutSource} title={s}>{s}</span>)}</dd>
          </>
        )}
        {updated && (
          <>
            <dt className={t.aboutLabel}>updated</dt>
            <dd className={t.aboutValue}>{updated}{author ? ` · ${author}` : ''}</dd>
          </>
        )}
      </dl>
    </div>
  );
}

export function SharePanel({ close, canEdit }) {
  const { state, map, params } = React.useContext(MapViewContext);
  const { baseUrl, authPermissions: patternAuthPermissions } = React.useContext(MapEditorContext) || {};
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Button, Icon, Switch } = UI || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };
  const [keepView, setKeepView] = React.useState(true);
  const [copied, copy] = useCopied();

  const page = `${window.location.origin}${window.location.pathname}`;
  const view = keepView ? viewQuery({ map, layers: state?.symbology?.layers }) : '';
  const link = view ? `${page}?${view}` : page;
  const embedSrc = `${page}?embed=1${view ? `&${view}` : ''}`;
  const embed = `<iframe src="${embedSrc}" width="100%" height="480"></iframe>`;

  const audience = mapAudience({ patternAuthPermissions, mapAuthPermissions: state?.authPermissions });

  return (
    <div className={t.share}>
      <div className={t.shareHeader}>
        <span className={t.shareTitle}>Share this map</span>
        <Button activeStyle='iconInline' title='Close' onClick={close}><Icon icon='XMark' className={t.shareClose} /></Button>
      </div>
      <div className={t.shareBody}>
        <div>
          <label className={t.fieldLabel} htmlFor='mapview-share-link'>link</label>
          <div className={t.linkRow}>
            <input id='mapview-share-link' readOnly className={t.linkField} value={link} onFocus={e => e.target.select()} />
            <Button activeStyle='primary' onClick={() => copy('link', link)}>
              <Icon icon={copied === 'link' ? 'Check' : 'Copy'} className={t.copyIcon} />{copied === 'link' ? 'copied' : 'copy'}
            </Button>
          </div>
          <label className={t.keepView}>
            <Switch size='xs' enabled={keepView} setEnabled={setKeepView} label='keep this view' />
            keep this view: zoom, position and which layers are on
          </label>
        </div>
        <div>
          <p className={t.fieldLabel}>embed</p>
          <div className={t.embedCode}>{embed}</div>
          <div className={t.embedCopy}>
            <Button activeStyle='linkMeta' onClick={() => copy('embed', embed)}>
              <Icon icon={copied === 'embed' ? 'Check' : 'Copy'} className={t.copyIconSmall} />{copied === 'embed' ? 'copied' : 'copy embed code'}
            </Button>
          </div>
        </div>
        <div className={t.audience}>
          <Icon icon={audience.isPublic ? 'Globe' : 'Lock'} className={t.audienceIcon} />
          <p className={t.audienceText}>
            {audience.isPublic ? (
              <>Anyone can open this link: <b className={t.audienceStrong}>public</b> has View on this map.</>
            ) : audience.groups.length ? (
              <>Only <b className={t.audienceStrong}>{joinNames(audience.groups)}</b>{audience.users ? ` and ${audience.users} more ${audience.users === 1 ? 'person' : 'people'}` : ''} can open this link.</>
            ) : audience.users ? (
              <>Only <b className={t.audienceStrong}>{audience.users} {audience.users === 1 ? 'person' : 'people'}</b> can open this link.</>
            ) : (
              <>Anyone <b className={t.audienceStrong}>signed in</b> can open this link.</>
            )}
            {canEdit && <> <Link to={`${baseUrl}/edit/${params?.id}?details=access`} className={t.manageAccess}>Manage access</Link></>}
          </p>
        </div>
      </div>
    </div>
  );
}

export function MapViewBar({ row, sources, canEdit }) {
  const { state, params } = React.useContext(MapViewContext);
  const { baseUrl } = React.useContext(MapEditorContext) || {};
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Button, Icon, Popup } = UI || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };
  const updated = shortDate(row?.updated_at);

  return (
    <div className={t.bar}>
      <Link to={baseUrl || '/'} title='All maps' className={t.mapsLink}>
        <Icon icon='Map' className={t.mapsIcon} />
      </Link>
      <span className={t.separator}>/</span>
      <h1 className={t.name} title={state?.name}>{state?.name || 'Untitled map'}</h1>
      <span className={t.barCategories}><CategoryPills categories={state?.categories} compact /></span>
      <span className={t.spacer} />
      {updated && <span className={t.updated}>updated {updated}</span>}
      <Popup button={
        <Button activeStyle='iconRow' title='About this map'><Icon icon='Info' className={t.barIcon} /></Button>
      }>
        <AboutPanel row={row} sources={sources} />
      </Popup>
      <Popup button={
        <button type='button' className={t.barButton}>
          <Icon icon='LinkIcon' className={t.barButtonIcon} /><span className={t.barButtonLabel}>share</span>
        </button>
      }>
        {({ setOpen }) => <SharePanel close={() => setOpen(false)} canEdit={canEdit} />}
      </Popup>
      {canEdit && (
        <Link to={`${baseUrl}/edit/${params?.id}`} title='Open in the editor (you have Edit on this map)' className={t.barButton}>
          <Icon icon='Pencil' className={t.barButtonIcon} /><span className={t.barButtonLabel}>edit</span>
        </Link>
      )}
    </div>
  );
}
