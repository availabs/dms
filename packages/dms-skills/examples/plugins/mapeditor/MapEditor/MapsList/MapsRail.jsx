/* eslint-disable react/prop-types -- the plugin declares no PropTypes (props are documented beside each component) */
// The Maps List's category rail (224px): All maps, Uncategorized, the categories with their swatches (the open one
// lists its subcategories), then — for authors — the pattern's hidden categories (task D4) at the end.
// Design: design_system_v6/pages/mapeditor-maps.html. Task: mapeditor-map-view-and-maps-list-pages.md (Phase 2).
import React, { useContext } from "react";
import { Link } from "react-router";
import { ThemeContext } from "~/dms/packages/dms/src";
import { catColor, catHref } from "~/dms/packages/dms/src/patterns/datasets/utils/categoryColors";
import { mapsListTheme } from "./MapsList.theme";
import { UNCATEGORIZED } from "./mapsList";

// `categories`: [{ name, count, subs: [name…] }]; `hidden`: the same for the hidden ones (authors only, else [])
export function MapsRail({ cat, allCount, uncategorizedCount, categories, hidden }) {
  const { UI, theme } = useContext(ThemeContext) || {};
  const t = { ...mapsListTheme, ...(theme?.mapeditor?.mapsList || {}) };
  const parts = cat ? cat.split('/') : [];
  const top = parts[0] || null;
  return (
    <nav aria-label='Map categories' className={t.rail}>
      <Link to='?' className={!cat ? t.railItemActive : t.railItem}>
        <span className={t.railText}>All maps</span>
        <span className={!cat ? t.railCountActive : t.railCount}>{allCount}</span>
      </Link>
      {uncategorizedCount > 0 ? (
        <Link to={catHref(UNCATEGORIZED)} className={`${cat === UNCATEGORIZED ? t.railItemActive : t.railItem} ${t.railItemItalic}`}>
          <span className={t.railDotEmpty} />
          <span className={t.railText}>Uncategorized</span>
          <span className={cat === UNCATEGORIZED ? t.railCountActive : t.railCount}>{uncategorizedCount}</span>
        </Link>
      ) : null}
      {categories.map(c => (
        <React.Fragment key={c.name}>
          <Link to={catHref(c.name)} className={top === c.name ? t.railItemActive : t.railItem}>
            <span className={t.railDot} style={{ backgroundColor: catColor(c.name, t.categorySwatches) }} />
            <span className={t.railText}>{c.name}</span>
            <span className={top === c.name ? t.railCountActive : t.railCount}>{c.count}</span>
          </Link>
          {top === c.name && c.subs.length ? (
            <div className={t.railSubList}>
              {c.subs.map(sub => (
                <Link key={sub} to={catHref(`${c.name}/${sub}`)}
                  className={parts[1] === sub ? t.railSubItemActive : t.railSubItem}>{sub}</Link>
              ))}
            </div>
          ) : null}
        </React.Fragment>
      ))}
      {hidden.length ? (
        <div className={t.railHiddenGroup}>
          <div className={t.railHiddenLabel}>hidden</div>
          {hidden.map(c => (
            <Link key={c.name} to={catHref(c.name)} className={top === c.name ? t.railItemActive : t.railHiddenItem}>
              <UI.Icon icon={t.railHiddenIcon} className={t.railHiddenIconClass} />
              <span className={t.railText}>{c.name}</span>
              <span className={t.railCount}>{c.count}</span>
            </Link>
          ))}
        </div>
      ) : null}
    </nav>
  );
}
