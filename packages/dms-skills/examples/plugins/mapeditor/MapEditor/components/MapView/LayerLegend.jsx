/* eslint-disable react/prop-types -- the plugin declares no PropTypes (props are documented beside each component) */
// A layer's swatch and legend on the Map View (design: mapeditor-view.html, the layers panel). The legend kinds are
// MapViewerLegend's (categories, steps, horizontal ramp, circles), drawn in the v6 look.
import React from "react"
import { ThemeContext } from "~/dms/packages/dms/src"
import { fnumIndex } from "../LayerEditor/datamaps"
import { mapViewTheme } from "./MapView.theme"
import { legendKind } from "./mapView"

// The geometry swatch beside a layer's name (fill / line / circle / heatmap). Decorative, not an icon
// (mapeditor-icons.html 04); drawn in the layer's colour.
export function LayerSwatch({ type, color }) {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };
  const c = color || 'currentColor';
  const gradientId = React.useId();
  return (
    <svg viewBox='0 0 20 20' className={t.swatch} aria-hidden='true'>
      {type === 'line' ? (
        <path d='M2 15 C 7 4, 12 16, 18 5' fill='none' stroke={c} strokeWidth='2.5' strokeLinecap='round' />
      ) : type === 'circle' ? (
        <>
          <circle cx='6' cy='13' r='3' fill={c} />
          <circle cx='13' cy='7' r='3' fill={c} />
          <circle cx='15' cy='15' r='2' fill={c} />
        </>
      ) : type === 'heatmap' ? (
        <>
          <defs>
            <radialGradient id={gradientId}>
              <stop offset='0' stopColor={c} />
              <stop offset='1' stopColor={c} stopOpacity='0' />
            </radialGradient>
          </defs>
          <circle cx='10' cy='10' r='8' fill={`url(#${gradientId})`} />
        </>
      ) : (
        <rect x='3' y='3' width='14' height='14' rx='2' fill={c} fillOpacity='.7' stroke={c} />
      )}
    </svg>
  );
}

// One legend entry's mark, shaped by the layer's geometry.
function LegendMark({ type, color, borderColor, t }) {
  if (type === 'circle') return <span className={t.legendCircle} style={{ backgroundColor: color, borderColor: borderColor || color }} />;
  if (type === 'line') return <span className={t.legendLine} style={{ backgroundColor: color }} />;
  return <span className={t.legendSquare} style={{ backgroundColor: color }} />;
}

// The legend under a visible layer: nothing for a simple layer (its swatch is the legend).
export function LayerLegend({ layer }) {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...mapViewTheme, ...(theme?.mapeditor?.mapView || {}) };
  const kind = legendKind(layer);
  const items = layer?.['legend-data'] || [];

  if (!kind) return null;

  if (kind === 'loading') return <p className={t.legendLoading}>Creating legend…</p>;

  if (kind === 'circles') {
    return (
      <div>
        <div className={t.circles}>
          <span className={t.circleItem}>
            <span className={t.circleSmall} />
            <span className={t.rampLabel}>{fnumIndex(layer?.['lower-bound'])}</span>
          </span>
          <span className={t.circleItem}>
            <span className={t.circleLarge} />
            <span className={t.rampLabel}>{fnumIndex(layer?.['upper-bound'])}</span>
          </span>
        </div>
        {layer?.['data-column'] && <p className={t.circleColumn}>{layer['data-column']}</p>}
      </div>
    );
  }

  if (kind === 'ramp') {
    // the last step is the "other" bucket when the layer shows it (MapViewerLegend's HorizontalLegend)
    const showOther = (layer?.['category-show-other'] ?? '#ccc') === '#ccc';
    return (
      <div>
        <div className={t.ramp}>
          {items.map((d, i) => <span key={i} className={t.rampStep} style={{ backgroundColor: d.color }} />)}
        </div>
        <div className={t.rampLabels}>
          {items.map((d, i) => (
            <span key={i} className={t.rampLabel} title={String(d.label ?? '')}>
              {showOther && layer?.['layer-type'] === 'categories' && i === items.length - 1 ? 'N/A' : d.label}
            </span>
          ))}
        </div>
      </div>
    );
  }

  const borderColor = layer?.layers?.[0]?.paint?.['circle-stroke-color'];
  return (
    <div className={t.legendList}>
      {items.map((d, i) => (
        <div key={i} className={t.legendRow}>
          <LegendMark type={layer?.type} color={d.color} borderColor={typeof borderColor === 'string' ? borderColor : null} t={t} />
          <span className={t.legendLabel} title={String(d.label ?? '')}>{d.label}</span>
        </div>
      ))}
    </div>
  );
}
