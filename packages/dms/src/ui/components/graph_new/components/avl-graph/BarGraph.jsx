import React from "react"

import { scaleBand, scaleLinear } from "d3-scale"
import { select as d3select } from "d3-selection"
import { range as d3range } from "d3-array"
import { format as d3format } from "d3-format"

import isEqual from "lodash-es/isEqual"
import get from "lodash-es/get"

import {
  AxisBottom,
  AxisLeft,
  AxisRight,
  HoverCompContainer,
  useHoverComp,
  SeriesRowsHoverComp
} from "./components"

import {
  getColorFunc,
  Identity,
  EmptyArray,
  EmptyObject,
  DefaultMargin,
  DefaultXScale,
  DefaultYScale,
  strictNaN,
  getScale,
  toTimeValue,
  isDateOnly,
  timeAxisTickValues,
  useSetSize
} from "./utils"

import "./avl-graph.css"

export const DefaultBarHoverComp = ({ showTotals = true, ...props }) => (
  // `showTotals = true` is Bar's own historical default and stays here: PieGraph deliberately
  // has none, so an omitted prop means no total row on a pie. See SeriesRowsHoverComp.
  <SeriesRowsHoverComp { ...props } showTotals={ showTotals }
    orderedKeys={ (keys, data) => keys.filter(key => get(data, ["data", key], false)).reverse() }
    colorForKey={ (data, key) => get(data, ["barValues", key, "color"], null) }/>
);

const DefaultHoverCompData = {
  HoverComp: DefaultBarHoverComp,
  indexFormat: Identity,
  keyFormat: Identity,
  valueFormat: Identity,
  valueLabel: null,
  position: "side",
  showTotals: true
}

const InitialState = {
  xDomain: [],
  yDomain: [],
  XScale: scaleBand(),
  YScale: scaleLinear(),
  adjustedWidth: 0,
  adjustedHeight: 0,
  barData: [],
  cutMarks: [],
  hasData: false
}

export const BarGraph = props => {

  const {
    data: dataProp = EmptyArray,
    keys = EmptyArray,
    margin = EmptyObject,
    hoverComp = EmptyObject,
    axisBottom = null,
    xScale = EmptyObject,
    axisLeft = null,
    axisRight = null,
    yScale = EmptyObject,
    indexBy = "index",
    className = "",
    paddingInner = 0,
    paddingOuter = 0,
    padding,
    colors,
    colorsByKey,
    groupMode = "stacked",
    orientation = "vertical",
    showAnimations = false,
    theme = EmptyObject,
    addons = EmptyArray,
    highlights = EmptyArray,
    barOpacity = null,
    bgColor = "#ffffff",
    onBarEnter = null,
    onBarLeave = null,
    onStackEnter = null,
    onStackLeave = null
  } = props;

  const Margin = React.useMemo(() => {
    return { ...DefaultMargin, ...margin };
  }, [margin]);

  const HoverCompData = React.useMemo(() => {
    const hcData = { ...DefaultHoverCompData, ...hoverComp };
    if (typeof hcData.indexFormat === "string") {
      hcData.indexFormat = d3format(hcData.indexFormat);
    }
    if (typeof hcData.keyFormat === "string") {
      hcData.keyFormat = d3format(hcData.keyFormat);
    }
    if (typeof hcData.valueFormat === "string") {
      hcData.valueFormat = d3format(hcData.valueFormat);
    }
    return hcData;
  }, [hoverComp]);

  const AxisBottomData = React.useMemo(() => {
    if (!axisBottom) return false;
    const AxisBottomData = { ...axisBottom };
    if (typeof axisBottom.format === "string") {
      AxisBottomData.format = d3format(axisBottom.format);
    }
    return AxisBottomData;
  }, [axisBottom]);

  const AxisLeftData = React.useMemo(() => {
    if (!axisLeft) return false;
    const AxisLeftData = { ...axisLeft };
    if (typeof axisLeft.format === "string") {
      AxisLeftData.format = d3format(axisLeft.format);
    }
    return AxisLeftData;
  }, [axisLeft]);

// console.log("BarGraph::AxisLeftData", AxisLeftData);

  const AxisRightData = React.useMemo(() => {
    if (!axisRight) return false;
    const AxisRightData = { ...axisRight };
    if (typeof axisRight.format === "string") {
      AxisRightData.format = d3format(axisRight.format);
    }
    return AxisRightData;
  }, [axisRight]);

  const colorFunc = React.useMemo(() => {
    return getColorFunc(colors, colorsByKey);
  }, [colors, colorsByKey]);

  const ref = React.useRef(),
    { width, height } = useSetSize(ref),
    [state, setState] = React.useState(InitialState);

  const PREVIOUS_BAR_DATA = React.useRef(new Map());

  const isHorizontal = orientation === "horizontal";

  // Opt-in continuous x-axis: a non-"band" xScale.type (e.g. "time" / "linear") positions bars at
  // their real x-value with proportional gaps instead of equal-width categories. Default is "band"
  // (unchanged). coerceX maps the index value into the scale's domain type.
  const xScaleType = (xScale && xScale.type) || DefaultXScale.type;
  const isXBand = xScaleType === "band";
  const coerceX = xScaleType === "time" ? toTimeValue
    : xScaleType === "linear" ? (v => +v)
    : (v => v);

  // xAxis.windowDays (time axis only): the last N days, today included, whatever days have rows —
  // a fixed "last 14 days" frame. Rows outside it aren't drawn, so they don't move the scales.
  const windowDays = xScaleType === "time" && +xScale?.windowDays > 0 ? Math.round(+xScale.windowDays) : 0;
  const { data, windowDomain } = React.useMemo(() => {
    if (!windowDays) return { data: dataProp, windowDomain: null };
    const DAY = 86400000;
    const end = new Date(); end.setHours(0, 0, 0, 0);
    const start = new Date(end); start.setDate(start.getDate() - (windowDays - 1));
    const inWindow = dataProp.filter(d => {
      const t = +toTimeValue(get(d, indexBy, null));
      return isFinite(t) && t >= +start && t < +end + DAY;
    });
    return { data: inWindow, windowDomain: [new Date(+start - DAY / 2), new Date(+end + DAY / 2)] };
  }, [dataProp, windowDays, indexBy]);

// console.log("BarGraph::width, height", width, height);

  React.useEffect(() => {

    if (!(width && height)) return;

    const adjustedWidth = Math.max(0, width - (Margin.left + Margin.right)),
      adjustedHeight = Math.max(0, height - (Margin.top + Margin.bottom));

    const xdGetter = data => data.map(d => coerceX(get(d, indexBy, null)));
    // Date-only x values ("YYYY-MM-DD") are daily bins: each bar is one day wide (and the domain
    // pads half a day), whatever the gap to its neighbour, so two days far apart don't each draw as
    // a multi-day block.
    const DAY = 86400000;
    const dailyBins = xScaleType === "time" && data.length > 0 && data.every(d => isDateOnly(get(d, indexBy, null)));
    // Non-band x-axis: build a [min,max] extent domain (band uses the full category list).
    let xDomainOverride = windowDomain || undefined;
    if (!isXBand && !windowDomain) {
      const nums = data.map(d => +coerceX(get(d, indexBy, null))).filter(n => isFinite(n));
      if (nums.length) {
        const lo = Math.min(...nums), hi = Math.max(...nums);
        // Pad the domain by ~half the smallest gap between values, so the first/last bars (which
        // are centered on their value) sit fully inside the plot instead of hanging half off the
        // y-axis / right edge. Uses the data's own step, so it scales with the granularity.
        const uniq = [...new Set(nums)].sort((a, b) => a - b);
        let gap = Infinity;
        for (let i = 1; i < uniq.length; i++) gap = Math.min(gap, uniq[i] - uniq[i - 1]);
        if (!isFinite(gap) || gap <= 0) gap = (hi - lo) || 86400000; // 1-day fallback
        if (dailyBins) gap = Math.min(gap, DAY);
        const padD = gap / 2;
        xDomainOverride = xScaleType === "time" ? [new Date(lo - padD), new Date(hi + padD)] : [lo - padD, hi + padD];
      }
    }
    const XScale = getScale({ ...DefaultXScale, ...xScale,
                              getter: xdGetter, data,
                              ...(xDomainOverride ? { domain: xDomainOverride } : {}),
                              range: isHorizontal ? [adjustedHeight, 0] : [0, adjustedWidth],
                              padding, paddingInner, paddingOuter
                            });
    const xDomain = XScale.domain();
    // A time x-axis gets day-aligned tick values (see timeAxisTickValues) unless the axis sets its own.
    // Its tick count follows the axis's tickDensity per 100px, as a band axis's does (d3's default
    // of ~10 ticked every day of a two-week frame, labels overlapping).
    const xTickCount = AxisBottomData?.ticks ?? Math.max(2, Math.floor(adjustedWidth / 100 * (AxisBottomData?.tickDensity ?? 2)));
    const xTickValues = xScaleType === "time" && !AxisBottomData?.tickValues
      ? timeAxisTickValues(XScale.ticks(xTickCount), AxisBottomData?.format)
      : undefined;

    // Bar cross-axis size: band scales expose bandwidth()/step(); a continuous scale doesn't, so
    // derive a width from the smallest gap between adjacent bar positions (proportional spacing).
    let bandwidth, step, outer;
    if (isXBand) {
      bandwidth = XScale.bandwidth();
      step = XScale.step();
      outer = XScale.paddingOuter() * step;
    } else {
      const px = data.map(d => XScale(coerceX(get(d, indexBy, null)))).filter(n => isFinite(n)).sort((a, b) => a - b);
      let minGap = Infinity;
      for (let i = 1; i < px.length; i++) minGap = Math.min(minGap, px[i] - px[i - 1]);
      if (!isFinite(minGap) || minGap <= 0) minGap = (isHorizontal ? adjustedHeight : adjustedWidth) * 0.06;
      if (dailyBins && px.length) {
        const d0 = XScale.domain()[0];
        minGap = Math.min(minGap, Math.abs(XScale(new Date(+d0 + DAY)) - XScale(d0)));
      }
      const inner = (padding != null ? padding : paddingInner) || 0;
      bandwidth = Math.max(2, minGap * (1 - inner));
      step = minGap;
      outer = 0;
    }
    // Bar cross-position: band → scale gives the slot's leading edge; continuous → center on the value.
    const barPos = d => isXBand ? XScale(get(d, indexBy)) : (XScale(coerceX(get(d, indexBy))) - bandwidth / 2);

    // Value-axis domain. Always spans zero ([min(0, lo), max(0, hi)]) so
    // negative values render as bars extending away from a zero baseline
    // (difference/diverging charts) instead of clamping to zero-height —
    // for all-positive data this is exactly the old [0, max] domain.
    const ydGetter = data => {
      if (xDomain.length) {
        let lo = Infinity, hi = -Infinity;
        if (groupMode === "stacked") {
          // Positives and negatives stack away from zero separately, so a
          // bar's extents are its positive sum and its negative sum — not
          // one signed total (which mixed signs would understate).
          data.forEach(c => {
            let pos = 0, neg = 0, valid = false;
            keys.forEach(k => {
              const v = get(c, k, 0);
              if (strictNaN(v)) return;
              valid = true;
              if (v >= 0) pos += v;
              else neg += v;
            });
            if (valid) {
              lo = Math.min(lo, neg);
              hi = Math.max(hi, pos);
            }
          });
        }
        else if (groupMode === "grouped") {
          data.forEach(c => {
            keys.forEach(k => {
              const v = get(c, k, 0);
              if (strictNaN(v)) return;
              lo = Math.min(lo, v);
              hi = Math.max(hi, v);
            });
          });
        }
        if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [];
        return [Math.min(0, lo), Math.max(0, hi)];
      }
      else {
        return [0, 0];
      }
    }

    const YScale = getScale({ ...DefaultYScale, ...yScale,
                              getter: ydGetter, data,
                              range: isHorizontal ? [0, adjustedWidth] : [adjustedHeight, 0],
                              padding, paddingInner, paddingOuter
                            });
    let yDomain = YScale.domain();

    // Author-configured Domain Min/Max ("yAxis" Domain Min/Max controls, and the
    // Scale Filter quick-picks which just set Domain Max) clamp the value-axis
    // scale — e.g. crop a chart dominated by one outlier so the rest of the data
    // becomes readable. The value axis is whichever of axisLeft/axisBottom carries
    // the yAxis config for this orientation (vertical: axisLeft; horizontal:
    // axisBottom — see components/BarGraph.jsx's wrapper). Only the end that's
    // actually set overrides; the other keeps its natural, data-driven value.
    const valueAxisConfig = isHorizontal ? AxisBottomData : AxisLeftData;
    if (valueAxisConfig && yDomain.length && (valueAxisConfig.domainMin != null || valueAxisConfig.domainMax != null)) {
      const lo = (valueAxisConfig.domainMin != null && valueAxisConfig.domainMin !== '') ? +valueAxisConfig.domainMin : yDomain[0];
      const hi = (valueAxisConfig.domainMax != null && valueAxisConfig.domainMax !== '') ? +valueAxisConfig.domainMax : yDomain[yDomain.length - 1];
      yDomain = [lo, hi];
      YScale.domain(yDomain);
    }

    // A Domain Max below the tallest bar (an author's own, or one of the Scale Filter's
    // stops) cuts that bar. It used to run on through the top margin and stop wherever the
    // SVG ended, so it read as a bar that just happened to end there. Bars over the crop
    // are now clipped to the plot and marked with a torn edge at the cut (CutMark below);
    // the tooltip still reports the true value. Nothing changes for a chart that has no
    // Domain Max, or whose bars all fit under it.
    const cropTop = (valueAxisConfig && valueAxisConfig.domainMax != null && valueAxisConfig.domainMax !== '' &&
      Number.isFinite(+valueAxisConfig.domainMax)) ? +valueAxisConfig.domainMax : null;
    const cutMarks = [];

    const zeroYdomain = (yDomain[0] === 0) && (yDomain[1] === 0);
    if (zeroYdomain) {
      YScale.range([adjustedHeight, adjustedHeight]);
      yDomain = [];
    }

    const NEXT_BAR_DATA = new Map();

    const barData = [];

    data.forEach((d, i) => {

      const id = d[indexBy].toString();

      let stackData = null;

      const barValues = {};

      if (groupMode === "stacked") {
        // Segments are measured from the zero baseline (YScale(0)) so
        // negative values stack away from zero on their own side. With an
        // all-positive [0, max] domain, zero sits at the axis (adjustedHeight
        // vertical / 0 horizontal) and this is exactly the old geometry.
        const zero = YScale(0);
        let posCurrent = zero;
        let negCurrent = zero;

        const stacks = keys.map((key, ii) => {
          const value = get(d, key, 0),
            segLen = Math.abs(YScale(value) - zero) || 0,
            color = colorFunc(value, ii, key, d);

          let x, y;
          if (isHorizontal) {
            y = 0;
            if (value >= 0) { x = posCurrent; posCurrent += segLen; }
            else { negCurrent -= segLen; x = negCurrent; }
          }
          else {
            x = 0;
            if (value >= 0) { posCurrent -= segLen; y = posCurrent; }
            else { y = negCurrent; negCurrent += segLen; }
          }

          barValues[key] = { value, color };

          return {
            data: d,
            key,
            width: isHorizontal ? segLen : bandwidth,
            height: isHorizontal ? bandwidth : segLen,
            index: d[indexBy],
            y,
            x,
            color,
            value,
            barValues
          };
        });

        stackData = {
          stacks,
          barValues,
          left: isHorizontal ? 0 : barPos(d),
          top: isHorizontal ? barPos(d) : 0,
          data: d,
          state: PREVIOUS_BAR_DATA.current.delete(id) ? "updating" : "entering",
          id
        }

        // A stacked bar's height is its positive sum (as in ydGetter), so the whole bar is
        // cut, and it gets one mark across its full width.
        if (cropTop !== null) {
          const posTotal = stacks.reduce((a, c) => a + (c.value > 0 ? +c.value : 0), 0);
          if (posTotal > cropTop) {
            cutMarks.push(isHorizontal
              ? { id, pos: stackData.top, span: bandwidth }
              : { id, pos: stackData.left, span: bandwidth });
          }
        }
      }
      else if (groupMode === "grouped") {
        // Same zero-baseline treatment as the stacked branch: each bar spans
        // from YScale(0) to YScale(value), so negatives extend below/left of
        // the baseline. All-positive [0, max] domain → old geometry exactly.
        const zero = YScale(0);
        const stacks = keys.map((key, ii) => {
          const value = get(d, key, 0),
            segLen = Math.abs(YScale(value) - zero) || 0,
            valuePos = isHorizontal
              ? (value >= 0 ? zero : YScale(value))
              : (value >= 0 ? YScale(value) : zero),
            color = colorFunc(value, ii, key, d);

          barValues[key] = { value, color };

          const stack = {
              data: d,
              key,
              width: isHorizontal ? segLen : bandwidth / keys.length,
              height: isHorizontal ? bandwidth / keys.length : segLen,
              index: d[indexBy],
              y: isHorizontal ? (bandwidth / keys.length) * ii : valuePos,
              x: isHorizontal ? valuePos : (bandwidth / keys.length) * ii,
              color,
              value,
              barValues
            };
          return stack;
        });

        stackData = {
          stacks,
          barValues,
          left: isHorizontal ? 0 : (isXBand ? outer + i * step : barPos(d)),
          top: isHorizontal ? (isXBand ? adjustedHeight - (outer + (i + 1) * step) : barPos(d)) : 0,
          data: d,
          state: PREVIOUS_BAR_DATA.current.delete(id) ? "updating" : "entering",
          id
        };

        // Grouped bars stand side by side, so each series bar over the crop gets its own mark.
        if (cropTop !== null) {
          stacks.forEach(st => {
            if (!(st.value > cropTop)) return;
            cutMarks.push(isHorizontal
              ? { id: `${ id }-${ st.key }`, pos: stackData.top + st.y, span: st.height }
              : { id: `${ id }-${ st.key }`, pos: stackData.left + st.x, span: st.width });
          });
        }
      }

      if (stackData) {
        NEXT_BAR_DATA.set(id, stackData);
        barData.push(stackData);
      }
    });
// END data.forEach

    const hasData = Boolean(barData.length);

    if (showAnimations) {
      for (const d of PREVIOUS_BAR_DATA.current.values()) {
        barData.push({ ...d, state: "exiting" });
      }
    }

    setState({
      xDomain, yDomain, XScale, YScale, xTickValues,
      adjustedWidth, adjustedHeight,
      barData, cutMarks, hasData
    });

    PREVIOUS_BAR_DATA.current = NEXT_BAR_DATA;

  }, [data, keys, width, height, groupMode,
      Margin, colorFunc, indexBy, orientation,
      padding, paddingInner, paddingOuter, showAnimations,
      AxisLeftData, AxisBottomData
    ]
  );

  const {
    xDomain, XScale, xTickValues,
    yDomain, YScale,
    barData, cutMarks, hasData,
    ...restOfState
  } = state;

  // Per-instance id for the plot clip (a page can carry many bar graphs). useId is
  // SSR-stable; its punctuation is stripped because it ends up inside url(#…).
  const clipId = `avl-bar-clip-${ React.useId().replace(/[^a-zA-Z0-9_-]/g, "") }`;
  const clipBars = cutMarks.length > 0;

  const {
    onMouseMove,
    onMouseLeave,
    hoverData
  } = useHoverComp(ref);

  const {
    HoverComp,
    position,
    show: showHoverComp,
    ...restOfHoverCompData
  } = HoverCompData;

  return (
    <div className="w-full h-full avl-graph-container relative" ref={ ref }>

      <svg className={ `w-full h-full block avl-graph ${ className }` }>
        { isHorizontal ?
          <g>
            { !AxisBottomData ? null :
              <AxisBottom type="linear"
                { ...restOfState }
                margin={ Margin }
                scale={ YScale }
                domain={ yDomain }
                showAnimations={ showAnimations }
                hasData={ hasData }
                { ...AxisBottomData }/>
            }
            { !AxisLeftData ? null :
              <AxisLeft type={ isXBand ? "band" : "linear" }
                { ...restOfState }
                margin={ Margin }
                scale={ XScale }
                domain={ xDomain }
                showAnimations={ showAnimations }
                hasData={ hasData }
                { ...AxisLeftData }/>
            }
            { !AxisRightData ? null :
              <AxisRight type="band"
                { ...restOfState }
                margin={ Margin }
                scale={ XScale }
                domain={ xDomain }
                showAnimations={ showAnimations }
                hasData={ hasData }
                { ...AxisRightData }/>
            }
          </g> :
          <g>
            { !AxisBottomData ? null :
              <AxisBottom type={ isXBand ? "band" : "linear" }
                { ...restOfState }
                margin={ Margin }
                scale={ XScale }
                domain={ xDomain }
                showAnimations={ showAnimations }
                hasData={ hasData }
                { ...AxisBottomData }
                tickValues={ AxisBottomData.tickValues ?? xTickValues }/>
            }
            { !AxisLeftData ? null :
              <AxisLeft type="linear"
                { ...restOfState }
                margin={ Margin }
                scale={ YScale }
                domain={ yDomain }
                showAnimations={ showAnimations }
                hasData={ hasData }
                { ...AxisLeftData }/>
            }
            { !AxisRightData ? null :
              <AxisRight type="linear"
                { ...restOfState }
                margin={ Margin }
                scale={ YScale }
                domain={ yDomain }
                showAnimations={ showAnimations }
                hasData={ hasData }
                { ...AxisRightData }/>
            }
          </g>
        }
        <g style={ { transform: `translate(${ Margin.left }px, ${ Margin.top }px)` } }
          onMouseLeave={ onMouseLeave }
        >
          { !clipBars ? null :
            <clipPath id={ clipId }>
              <rect x={ 0 } y={ 0 } width={ state.adjustedWidth } height={ state.adjustedHeight }/>
            </clipPath>
          }
          <g clipPath={ clipBars ? `url(#${ clipId })` : undefined }>
            { barData.map(({ id, ...rest }) =>
                <Bar key={ id } index={ id } { ...rest }
                  svgHeight={ state.adjustedHeight }
                  onMouseMove={ onMouseMove }
                  showAnimations={ showAnimations }
                  barOpacity={ barOpacity }
                  highlights={ highlights }
                  onBarEnter={ onBarEnter }
                  onBarLeave={ onBarLeave }
                  onStackEnter={ onStackEnter }
                  onStackLeave={ onStackLeave }/>
              )
            }
          </g>
          { cutMarks.map(({ id, pos, span }) =>
              <CutMark key={ id } pos={ pos } span={ span }
                isHorizontal={ isHorizontal }
                edge={ isHorizontal ? state.adjustedWidth : 0 }
                color={ bgColor }/>
            )
          }
          { !barData.length ? null :
            addons.map((AddOn, i) => (
              <AddOn key={ i } { ...state }
                xScale={ XScale }
                yScale={ YScale }
                showAnimations={ showAnimations }/>
            ))
          }
        </g>
      </svg>

      { !showHoverComp ? null :
        <HoverCompContainer { ...hoverData }
          position={ position }
          svgWidth={ width }
          svgHeight={ height }
          margin={ Margin }
          theme={ theme }
        >
          { !hoverData.data ? null :
            <HoverComp data={ hoverData.data } keys={ keys }
              { ...restOfHoverCompData }/>
          }
        </HoverCompContainer>
      }

    </div>
  )
}

// The torn edge on a bar cut by the crop: a zigzag in the chart's background colour,
// 7px inside the cut, across the bar's full width (vertical) or height (horizontal).
// The 3.5px of bar left beyond it says the bar carries on past the axis. One tooth per
// ~6px, at least two, so a thin bar still reads as torn rather than notched.
const CUT_INSET = 7;
const CUT_AMPLITUDE = 3.5;

const CutMark = ({ pos, span, isHorizontal, edge, color }) => {
  if (!(span > 0)) return null;
  const teeth = Math.max(2, Math.round(span / 6));
  const seg = span / teeth;
  const along = [];
  for (let t = 1; t <= teeth; t++) {
    along.push([pos + seg * t - seg / 2, t % 2 ? -CUT_AMPLITUDE : CUT_AMPLITUDE]);
    along.push([pos + seg * t, 0]);
  }
  // Vertical bars are cut at the plot top (y = 0); horizontal ones at its right edge.
  const point = ([a, offset]) => isHorizontal
    ? `${ edge - CUT_INSET + offset },${ a }`
    : `${ a },${ edge + CUT_INSET + offset }`;
  const d = `M${ point([pos, 0]) } ${ along.map(p => `L${ point(p) }`).join(" ") }`;
  return (
    <path className="avl-cut" d={ d } fill="none"
      stroke={ color } strokeWidth={ 2.5 } strokeLinejoin="round"
      pointerEvents="none"/>
  );
}

const Stack = React.memo(props => {

  const {
    state,
    width,
    svgHeight,
    height,
    y,
    x,
    color,
    onMouseMove,
    Key, index, value, data, barValues,
    showAnimations,
    highlight,
    barOpacity,
    onStackEnter,
    onStackLeave
  } = props;

  const ref = React.useRef();

  const transitionWrapper = React.useMemo(() => {
    return showAnimations ?
      selection => selection.transition().duration(1000) :
      selection => selection;
  }, [showAnimations]);

  React.useEffect(() => {
    if (state === "entering") {
      const selection = d3select(ref.current)
        .attr("width", width)
        .attr("height", 0)
        .attr("x", x)
        .attr("y", svgHeight);

      transitionWrapper(selection)
          .attr("height", height)
          .attr("y", y)
          .attr("fill", color);
    }
    else if (state === "exiting") {
      transitionWrapper(d3select(ref.current))
        .attr("height", 0)
        .attr("y", svgHeight);
    }
    else {
      transitionWrapper(d3select(ref.current))
        .attr("height", height)
        .attr("x", x)
        .attr("y", y)
        .attr("width", width)
        .attr("fill", color);
    }
  }, [ref, state, width, svgHeight, height, x, y, color, transitionWrapper]);

  // const highlight = React.useMemo(() => {
  //   const filtered = highlights.filter(h => h.type === "key" && h.value === Key);
  //   return Boolean(filtered.length);
  // }, [highlights, Key]);

  const _onMouseMove = React.useCallback(e => {
    onMouseMove(e, { color, key: Key, index, value, data, barValues });
  }, [onMouseMove, color, Key, index, value, data, barValues]);

  const doOnStackEnter = React.useMemo(() => {
    if (typeof onStackEnter === "function") {
      return e => {
        onStackEnter(e, { index, key: Key, data });
      }
    }
  }, [onStackEnter, index, Key, data]);

  const doOnStackLeave = React.useMemo(() => {
    if (typeof onStackLeave === "function") {
      return e => {
        onStackLeave(e, { index, key: Key, data });
      }
    }
  }, [onStackLeave, index, Key, data]);

  return (
    <rect className="avl-stack" ref={ ref }
      style={ {
        fill: highlight ? "red" : null,
        // highlight always wins (full opacity); otherwise an explicit barOpacity
        // sets the fill inline (overriding the CSS 0.75). null → CSS governs (BC).
        fillOpacity: highlight ? 1.0 : (barOpacity ?? null)
      } }
      onMouseMove={ _onMouseMove }
      onMouseEnter={ doOnStackEnter }
      onMouseLeave={ doOnStackLeave }/>
  )
})

const Bar = React.memo(props => {

  const {
    stacks,
    index,
    left = 0, top = 0,
    state,
    showAnimations,
    highlights,
    onBarEnter,
    onBarLeave,
    ...restOfProps
  } = props;

  const ref = React.useRef();

  React.useEffect(() => {
    if (state === "entering") {
      d3select(ref.current)
        .attr("transform", `translate(${ left } ${ top })`);
    }
    else {
      const selection = d3select(ref.current);
      if (showAnimations) {
        selection.transition().duration(1000)
          .attr("transform", `translate(${ left } ${ top })`);
      }
      else {
        selection.attr("transform", `translate(${ left } ${ top })`);
      }
    }
  }, [ref, state, left, top, showAnimations]);

  const highlight = React.useMemo(() => {
    const filtered = highlights.filter(h => h.type === "index" && h.value == index);
    return Boolean(filtered.length);
  }, [highlights, index]);

  const doOnBarEnter = React.useMemo(() => {
    if (typeof onBarEnter === "function") {
      return e => {
        onBarEnter(e, { index, stacks })
      }
    }
  }, [onBarEnter, index, stacks]);

  const doOnBarLeave = React.useMemo(() => {
    if (typeof onBarLeave === "function") {
      return e => {
        onBarLeave(e, { index, stacks })
      }
    }
  }, [onBarLeave, index, stacks]);

  return (
    <g className="avl-bar" ref={ ref }
      onMouseEnter={ doOnBarEnter }
      onMouseLeave={ doOnBarLeave }
    >
      { stacks.map(({ key, ...rest }, i) =>
          <Stack key={ key } Key={ key } state={ state }
            { ...restOfProps } { ...rest }
            showAnimations={ showAnimations }
            highlight={
              highlight || Boolean(highlights.find(h => h.type === "key" && h.value == key))
            }/>
        )
      }
    </g>
  )
})

export const generateTestBarData = (bars = 50, stacks = 5) => {
  const data = [], keys = [];

  d3range(stacks).forEach(s => {
    keys.push(`stack-${ s }`);
  });

  d3range(bars).forEach(b => {
    const bar = {
      index: `bar-${ b }`
    }
    keys.forEach(k => {
      const rand = Math.random() * 400 + 100;
      bar[k] = rand + (Math.random() * rand);
    })
    data.push(bar);
  });

  return { data, keys };
}
