import React from "react"
import colorbrewer from "colorbrewer"
import isEqual from "lodash-es/isEqual"
import get from "lodash-es/get"

import {
  scaleBand,
  scalePoint,
  scaleOrdinal,
  scaleLinear,
  scaleTime,
  scalePow,
  scaleLog,
  scaleSymlog,
  scaleQuantize,
  scaleQuantile
} from "d3-scale"

const ColorRanges = {}

for (const type in colorbrewer.schemeGroups) {
  colorbrewer.schemeGroups[type].forEach(name => {
    const group = colorbrewer[name];
    for (const length in group) {
      if (!(length in ColorRanges)) {
        ColorRanges[length] = [];
      }
      ColorRanges[length].push({
        type: `${ type[0].toUpperCase() }${ type.slice(1) }`,
        name,
        category: "Colorbrewer",
        colors: group[length]
      })
    }
  })
}

export { ColorRanges };
// console.log("ColorRanges", ColorRanges);

export const getColorRange = (size, name, reverse=false) => {
  let range = get(ColorRanges, [size], [])
    .reduce((a, c) => c.name === name ? c.colors : a, []).slice();
  if(reverse) {
    range.reverse()
  }
  return range
}

export const DEFAULT_COLORS = getColorRange(12, "Set3");

export const getColorFunc = (colors, colorsByKey) => {

  if (typeof colors === "function") {
    return colors;
  }

  let colorRange = [...DEFAULT_COLORS];

  if (typeof colors === "string") {
    const [k1, k2, reverse = false] = colors.split("-");
    colorRange = getColorRange(k1, k2);
    reverse && colorRange.reverse();
  }
  else if (Array.isArray(colors) && colors.length) {
    colorRange = [...colors];
  }

  // An explicit per-key color (e.g. a comparison-series variant's identity
  // color) wins over positional cycling — keeps a series' color stable across
  // re-orders/removals of OTHER series, and identical across separate graphs
  // that each independently resolve the same key. Falls back to today's
  // purely positional behavior when no key match is found (BC).
  return (d, i, key) => {
    if (colorsByKey && key != null && colorsByKey[key] != null) {
      return colorsByKey[key];
    }
    return colorRange[i % colorRange.length];
  }
}

const rgbRegex = /^rgb\((\d{1, 3}),\s*(\d{1, 3}),\s*(\d{1, 3})\)/;
const rgbaRegex = /^rgba\((\d{1, 3}),\s*(\d{1, 3}),\s*(\d{1, 3}),\s*(\d{1, 3})\)/;
const hexRegex = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})/;

export const color2rgba = (color, alpha) => {

  alpha = Math.max(0.0, Math.min(alpha, 1.0));

  if (rgbRegex.test(color)) {
    const [, r, g, b] = rgbaRegex.exec(color);
    return `rgba(${ r }, ${ g }, ${ b }, ${ alpha }`;
  }

  if (rgbaRegex.test(color)) {
    const [, r, g, b] = rgbaRegex.exec(color);
    return `rgba(${ r }, ${ g }, ${ b }, ${ alpha }`;
  }

  if (hexRegex.test(color)) {
    const [, hr, hg, hb] = hexRegex.exec(color);
    const r = parseInt(hr, 16).toString();
    const g = parseInt(hg, 16).toString();
    const b = parseInt(hb, 16).toString();
    return `rgba(${ r }, ${ g }, ${ b }, ${ alpha })`;
  }

  return color;
}

let id = 0;
export const getUniqueId = (string = "unique-id-") => {
  return `${ string }${ id++ }`;
}

export const strictNaN = v => (v === null) || (v === "") || isNaN(v);

// A time x-axis value: a date-only "YYYY-MM-DD" is read as LOCAL midnight. `new Date()` reads it as
// UTC midnight, which west of UTC is the previous evening, so a day's bar sat hours left of the
// local-midnight tick that labels it.
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
export const isDateOnly = v => typeof v === "string" && DATE_ONLY.test(v);
export const toTimeValue = v => (isDateOnly(v) ? new Date(`${ v }T00:00`) : new Date(v));

// Tick values for a time x-axis. d3 ticks a short range every few hours, so a label that names a
// day ("9/24") printed two or more times. When the formatted labels repeat, keep the ticks on a
// local midnight; a range that crosses no midnight keeps the first tick of each label. Ticks whose
// labels are already distinct are returned unchanged.
const isLocalMidnight = d => !d.getHours() && !d.getMinutes() && !d.getSeconds() && !d.getMilliseconds();
export const timeAxisTickValues = (ticks, format) => {
  if (typeof format !== "function") return ticks;
  const labels = ticks.map(d => format(d));
  if (new Set(labels).size === labels.length) return ticks;
  const midnights = ticks.filter(isLocalMidnight);
  if (midnights.length) return midnights;
  return ticks.filter((d, i) => !i || labels[i] !== labels[i - 1]);
};

export const DefaultXScale = {
  type: "band",
  domain: []
}
export const DefaultYScale = {
  type: "linear",
  domain: []
}

const ScaleMap = {
  "band": scaleBand,
  "point": scalePoint,
  "ordinal": scaleOrdinal,
  "linear": scaleLinear,
  "time": scaleTime,
  "power": scalePow,
  "log": scaleLog,
  "symlog": scaleSymlog,
  "quantize": scaleQuantize,
  "quantile": scaleQuantile
}

export const getScale = options => {
  let {
    type,
    domain,
    range,
    data,
    padding,
    paddingInner,
    paddingOuter,
    getter,
    exponent = 1,
    base = 10
  } = options;

  if (!domain?.length) {
    domain = getter(data);
  }

  const scale = ScaleMap[type]()
    .domain(domain)
    .range(range);

  if (type === "band") {
    scale.paddingInner(padding || paddingInner)
      .paddingOuter(padding || paddingOuter);
  }
  if (type === "point") {
    scale.paddingOuter(padding || paddingOuter);
  }
  if (type === "power") {
    scale.exponent(exponent);
  }
  if (type === "log") {
    scale.base(base);
  }
  return scale
}

export const Identity = i => i;

export const EmptyArray = [];

export const EmptyObject = {};

export const EmptyMap = new Map();

export const DefaultMargin = {
  left: 70,
  top: 20,
  right: 20,
  bottom: 30
};

export const DefaultAxis = {
  min: 0
}

// Value-axis [min, max] for a set of line series.
//
// The ceiling is the largest y across every series (never below zero) and the
// floor is `axisMin` (DefaultAxis.min = 0), EXCEPT that the domain always spans
// the data it plots: a series carrying negative values drops the floor to its own
// minimum. Difference-mode comparison series are signed by construction
// (Main - Compare), and a floor clamped at 0 drew their negative half below the
// plot area and outside the section. All-positive data returns the identical
// [axisMin, max] as before, so ordinary graphs are untouched. BarGraph's value
// axis already spans zero the same way.
//
// A series with any non-numeric y is skipped whole (its max reduces to NaN),
// which is the long-standing behavior and is preserved deliberately.
export const buildValueDomain = (series, axisMin = DefaultAxis.min) => {
  return series.reduce((acc, s) => {
    const high = s.data.reduce((a, d) => Math.max(a, +d.y), 0);
    if (isNaN(high)) return acc;
    const low = s.data.reduce((a, d) => Math.min(a, +d.y), axisMin);
    return [
      Math.min(low, acc.length ? acc[0] : axisMin),
      Math.max(high, acc.length ? acc[1] : 0)
    ];
  }, []);
}

// export const useHoverCompData = 

export const useShouldComponentUpdate = (props, width, height, additionalKeys = []) => {

  const prevProps = React.useRef({});
  const prevSize = React.useRef([null, null]);

  return React.useMemo(() => {
    if (!(width && height)) return false;
    
    const keys = get(props, "shouldComponentUpdate", []);
    if (keys.length) {
      keys.push(...additionalKeys);
    }

    const should = !isEqual([width, height], prevSize.current) ||
      keys.reduce((a, c) => {
        return a || !isEqual(get(prevProps, ["current", c]), get(props, c));
      }, !Boolean(keys.length));

    prevProps.current = keys.reduce((a, c) => {
      a[c] = props[c];
      return a;
    }, {});
    prevSize.current = [width, height];

    return should;
  }, [props, width, height, additionalKeys]);
}

const DEFAULT_SIZE = { width: 0, height: 0 };

const getBoundingClientRect = node => {
  if (!node) return DEFAULT_SIZE;
  return node.getBoundingClientRect();
}

export const useSetSizeOLD = (ref, callback) => {

  const node = "current" in ref ? ref.current : ref;

  const [size, setSize] = React.useState(null);

  const doSetSize = React.useCallback(() => {
    const rect = getBoundingClientRect(node);
    if ((rect?.width !== size?.width) || (rect?.height !== size?.height)) {
      if (typeof callback === "function") {
        callback(rect);
      }
      setSize(rect);
    }
  }, [node, size, callback]);

  React.useEffect(() => {
    if (node && !size) {
      doSetSize();
    }
  }, [node, size, doSetSize]);

  React.useEffect(() => {
    window.addEventListener("resize", doSetSize);
    return () => {
      window.removeEventListener("resize", doSetSize);
    }
  }, [doSetSize]);

  return size || DEFAULT_SIZE;
}

export const useSetSize = ref => {

  const [width, setWidth] = React.useState(0);
  const [height, setHeight] = React.useState(0);

  const size = React.useMemo(() => {
    return { width, height };
  }, [width, height]);

  const node = "current" in ref ? ref.current : ref;
  const rect = getBoundingClientRect(node);
  if (rect.width !== width) {
    setWidth(rect.width);
  }
  if (rect.height !== height) {
    setHeight(rect.height);
  }

  const doSetSize = React.useCallback(e => {
    const rect = getBoundingClientRect(node);
    if (rect.width !== width) {
      setWidth(rect.width);
    }
    if (rect.height !== height) {
      setHeight(rect.height);
    }
  }, [node, width, height]);

  React.useEffect(() => {
    window.addEventListener("resize", doSetSize);
    return () => {
      window.removeEventListener("resize", doSetSize);
    }
  }, [doSetSize]);

  return size;
}

export const theme = {
  textBase: "text-base",
    textSmall: "text-sm",
    textLarge: "text-lg",
    paddingBase: "py-1 px-2",
    paddingSmall: "py-0 px-1",
    paddingLarge: "py-2 px-4",

    contentBg: "bg-white",

    accent1: "bg-blue-100",
    accent2: "bg-gray-300",
    accent3: "bg-gray-400",
    accent4: "bg-gray-500",

    highlight1: "bg-blue-200",
    highlight2: "bg-blue-300",
    highlight3: "bg-blue-400",
    highlight4: "bg-blue-500"

}
