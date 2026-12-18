/* eslint-disable react/prop-types -- the plugin declares no PropTypes (props are documented beside each component) */
// The Maps List's map, three ways: a card (grid), a row (list) and a table row — the same data in each (thumbnail,
// categories, name, description, layer count, updated, who can view, View / Edit, the map menu).
// Design: design_system_v6/pages/mapeditor-maps.html. Task: mapeditor-map-view-and-maps-list-pages.md (Phase 2).
import React, { useContext } from "react";
import { Link, useNavigate } from "react-router";
import { ThemeContext } from "~/dms/packages/dms/src";
import { catColor, catHref } from "~/dms/packages/dms/src/patterns/datasets/utils/categoryColors";
import { MapEditorContext } from "../../context";
import blankThumbnail from "../../assets/map-thumbnail-blank.svg";
import { mapsListTheme } from "./MapsList.theme";
import { cardMeta, formatUpdated } from "./mapsList";

// the map's thumbnail (captured on save), or the default blank image
export function MapThumb({ map, frame }) {
  const { theme } = useContext(ThemeContext) || {};
  const t = { ...mapsListTheme, ...(theme?.mapeditor?.mapsList || {}) };
  return (
    <div className={frame || t.thumb}>
      <img src={map.thumbnail || blankThumbnail} alt='' loading='lazy' className={map.thumbnail ? t.thumbImage : t.thumbBlankImage} />
    </div>
  );
}

// top-level categories as swatched pills, subcategories as outlined ones; each opens that category in the rail
export function CategoryPills({ map }) {
  const { theme } = useContext(ThemeContext) || {};
  const t = { ...mapsListTheme, ...(theme?.mapeditor?.mapsList || {}) };
  return map.categories.map(([top, sub]) => (
    <React.Fragment key={`${top}/${sub || ''}`}>
      <Link to={catHref(top)} className={t.pill}>
        <span className={t.pillDot} style={{ backgroundColor: catColor(top, t.categorySwatches) }} />{top}
      </Link>
      {sub ? <Link to={catHref(`${top}/${sub}`)} className={t.pillSub}>{sub}</Link> : null}
    </React.Fragment>
  ));
}

// who may open the map, from its View grants: anyone (public) or only the groups granted View (editors)
export function AccessChip({ map }) {
  const { UI, theme } = useContext(ThemeContext) || {};
  const t = { ...mapsListTheme, ...(theme?.mapeditor?.mapsList || {}) };
  return map.isPublic ? (
    <span title='Anyone can view this map' className={t.accessChip}><UI.Icon icon='Globe' className={t.accessIcon} />public</span>
  ) : (
    <span title='Only groups granted View can open this map' className={t.accessChip}><UI.Icon icon='Lock' className={t.accessIcon} />editors</span>
  );
}

// The card menu, for someone with Edit on the map: the editor, its Map details on the Details or Access tab
// (`edit/:id?details=…`), duplicate (with Create on the pattern) and delete. Duplicate and delete are the page's.
export function MapMenu({ map, canCreate, onDuplicate, onDelete }) {
  const { UI, theme } = useContext(ThemeContext) || {};
  const t = { ...mapsListTheme, ...(theme?.mapeditor?.mapsList || {}) };
  const { baseUrl } = useContext(MapEditorContext);
  const navigate = useNavigate();
  const items = [
    { icon: 'Pencil', label: 'Open in the editor', to: `${baseUrl}/edit/${map.id}` },
    { icon: 'Info', label: 'Map details', to: `${baseUrl}/edit/${map.id}?details=details` },
    { icon: 'Lock', label: 'Access…', to: `${baseUrl}/edit/${map.id}?details=access` },
    ...(canCreate ? [{ icon: 'Copy', label: 'Duplicate', run: () => onDuplicate(map) }] : []),
    { icon: 'Trash', label: 'Delete', run: () => onDelete(map), danger: true },
  ];
  return (
    <UI.Popup button={
      <UI.Button activeStyle='iconRow' title='Map menu' aria-label='Map menu'>
        <UI.Icon icon='Ellipsis' className={t.menuIcon} />
      </UI.Button>
    }>
      {({ setOpen }) => (
        <div role='menu' className={t.menu}>
          {items.map(item => (
            <UI.Button key={item.label} role='menuitem' activeStyle={item.danger ? 'menuItemDanger' : 'menuItem'}
              onClick={() => { setOpen(false); if (item.to) navigate(item.to); else item.run(); }}>
              <UI.Icon icon={item.icon} className={item.danger ? t.menuItemIconDanger : t.menuItemIcon} />{item.label}
            </UI.Button>
          ))}
        </div>
      )}
    </UI.Popup>
  );
}

export function MapCard({ map, canCreate, onDuplicate, onDelete }) {
  const { UI, theme } = useContext(ThemeContext) || {};
  const t = { ...mapsListTheme, ...(theme?.mapeditor?.mapsList || {}) };
  const { baseUrl } = useContext(MapEditorContext);
  const viewUrl = `${baseUrl}/view/${map.id}`;
  return (
    <div className={t.card}>
      <Link to={viewUrl} className={t.cardThumbLink}><MapThumb map={map} /></Link>
      <div className={t.cardBody}>
        {map.categories.length ? <div className={t.pills}><CategoryPills map={map} /></div> : null}
        <Link to={viewUrl} className={t.cardTitle}>{map.name || 'Untitled map'}</Link>
        {map.description
          ? <p className={t.cardDescription}>{map.description}</p>
          : <p className={t.cardNoDescription}>No description yet.</p>}
        <span className={t.cardSpacer} />
        <div className={t.cardMetaRow}>
          <span className={t.cardMeta}>{cardMeta(map)}</span>
          <AccessChip map={map} />
        </div>
        <div className={t.cardActions}>
          <Link to={viewUrl} className={t.viewLink}>view →</Link>
          {map.canEdit ? (
            <Link to={`${baseUrl}/edit/${map.id}`} className={t.editLink}><UI.Icon icon='Pencil' className={t.editIcon} />edit</Link>
          ) : null}
          <span className={t.actionsSpacer} />
          {map.canEdit ? <MapMenu map={map} canCreate={canCreate} onDuplicate={onDuplicate} onDelete={onDelete} /> : null}
        </div>
      </div>
    </div>
  );
}

export function MapRow({ map }) {
  const { theme } = useContext(ThemeContext) || {};
  const t = { ...mapsListTheme, ...(theme?.mapeditor?.mapsList || {}) };
  const { baseUrl } = useContext(MapEditorContext);
  const viewUrl = `${baseUrl}/view/${map.id}`;
  const meta = cardMeta(map);
  return (
    <div className={t.row}>
      <Link to={viewUrl} className={t.rowThumbLink}><MapThumb map={map} frame={t.rowThumb} /></Link>
      <div className={t.rowMain}>
        {map.categories.length ? <div className={t.rowPills}><CategoryPills map={map} /></div> : null}
        <Link to={viewUrl} className={t.cardTitle}>{map.name || 'Untitled map'}</Link>
        {map.description ? <p className={t.rowDescription}>{map.description}</p> : null}
        <div className={t.rowMetaRow}>
          {meta ? <span className={t.rowMeta}>{meta}</span> : null}
          <AccessChip map={map} />
        </div>
      </div>
      <div className={t.rowAside}>
        <Link to={viewUrl} className={t.viewLink}>view →</Link>
        {map.canEdit ? <Link to={`${baseUrl}/edit/${map.id}`} className={t.rowEditLink}>edit</Link> : null}
      </div>
    </div>
  );
}

export function MapsTable({ maps }) {
  const { theme } = useContext(ThemeContext) || {};
  const t = { ...mapsListTheme, ...(theme?.mapeditor?.mapsList || {}) };
  const { baseUrl } = useContext(MapEditorContext);
  return (
    <div className={t.tableWrap}>
      <div className={t.tableScroll}>
        <table className={t.table}>
          <thead className={t.thead}>
            <tr>{['', 'name', 'category', 'layers', 'updated', 'access'].map(h => <th key={h} className={t.th}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {maps.map(map => (
              <tr key={map.id} className={t.tr}>
                <td className={t.tdThumb}>
                  <Link to={`${baseUrl}/view/${map.id}`}><MapThumb map={map} frame={t.tableThumb} /></Link>
                </td>
                <td className={t.td}><Link to={`${baseUrl}/view/${map.id}`} className={t.tableName}>{map.name || 'Untitled map'}</Link></td>
                <td className={t.td}>
                  <div className={t.tableCats}>
                    {map.categories.map(([top, sub]) => (
                      <React.Fragment key={`${top}/${sub || ''}`}>
                        <Link to={catHref(top)} className={t.tableCat}>
                          <span className={t.pillDot} style={{ backgroundColor: catColor(top, t.categorySwatches) }} />{top}
                        </Link>
                        {sub ? <Link to={catHref(`${top}/${sub}`)} className={t.pillSub}>{sub}</Link> : null}
                      </React.Fragment>
                    ))}
                  </div>
                </td>
                <td className={t.tdMono}>{map.layerCount ?? ''}</td>
                <td className={t.tdDate}>{formatUpdated(map.updatedAt)}</td>
                <td className={t.td}><AccessChip map={map} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
