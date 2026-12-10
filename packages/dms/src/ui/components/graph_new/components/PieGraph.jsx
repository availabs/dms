import React from "react"

import {
  groups as d3groups
} from "d3-array"
import get from "lodash-es/get"

import { PieGraph, Legend } from "./avl-graph"

import { strictNaN } from "../utils"
import { getAggFunc, useLegendSqueezeGuard, isTopLegend, isBottomLegend, isColumnLegendPosition, legendRowJustify } from "./utils"
import { getColorRange } from "../colorSchemeUnifier"

const PieGraphWrapper = props => {

  const [indexColumn, dataColumns, categoryColumn] = React.useMemo(() => {
    return [
      props.columns.find(c => c.target === "index"),
      props.columns.filter(c => c.target === "slice"),
      props.columns.find(c => c.target === "categorize")
    ]
  }, [props.columns]);

// console.log("PieGraphWrapper::indexColumn, dataColumns, categoryColumn", indexColumn, dataColumns, categoryColumn);

  const dataFromProps = React.useMemo(() => {

    // if (!(indexColumn || categoryColumn) || !dataColumns.length) return { data: [], keys: [] };

    const data = [];
    const keySet = new Set();

    if (indexColumn) {
      const groupsArray = [d => d[indexColumn.key]];
      if (categoryColumn) {
        groupsArray.push(d => d[categoryColumn.key])
      }

      const dataGroups = d3groups(props.viewData, ...groupsArray);

      for (const [index, iGroup] of dataGroups) {

        if (index === undefined) continue;

  // console.log("index", index, iGroup.length)

        const pie = { index };

        if (categoryColumn) {
          for (const [type, tGroup] of iGroup) {
            let value = 0;
            for (const dc of dataColumns) {
              const dcn = dc.key;
              const aggFunc = getAggFunc(dc);
              const v = aggFunc(tGroup, d => d[dcn]);
              if (v) {
                value += v;
              }
            }
            if (value) {
              keySet.add(type);
              pie[type] = value;
            }
          }
        }
        else {
          for (const dc of dataColumns) {
            const dcn = dc.key;
            const aggFunc = getAggFunc(dc);
            const value = aggFunc(iGroup, d => d[dcn]);
            if (value) {
              keySet.add(dcn);
              pie[dcn] = value;
            }
          }
        }
        if (Object.keys(pie).length > 1) {
          data.push(pie);
        }
      }
    }
    else if (categoryColumn) {

      const dataGroups = d3groups(props.viewData, d => d[categoryColumn.key]);

      const pie = { index: "" };

      for (const [type, tGroup] of dataGroups) {
        let value = 0;
        for (const dc of dataColumns) {
          const dcn = dc.key;
          const aggFunc = getAggFunc(dc);
          const v = aggFunc(tGroup, d => d[dcn]);
          if (v) {
            value += v;
          }
        }
        if (value) {
          keySet.add(type);
          pie[type] = value;
        }
      }
      if (Object.keys(pie).length > 1) {
        data.push(pie);
      }
    }
    else if (dataColumns.length) {

      const pie = { index: "" };

      for (const dc of dataColumns) {
        const dcn = dc.key;
        const aggFunc = getAggFunc(dc);
        const value = aggFunc(props.viewData, d => d[dcn]);
        if (value) {
          keySet.add(dcn);
          pie[dcn] = value;
        }
      }

      if (Object.keys(pie).length > 1) {
        data.push(pie);
      }
    }

    const keys = [...keySet];

    data.forEach(d => {
      d.sum = keys.reduce((a, c) => a + get(d, c, 0), 0);
    });

    if (indexColumn?.sort) {
      const sortDir = indexColumn.sort === "desc" ? -1 : 1;
      data.sort((a, b) => {
          const aNaN = strictNaN(a.index);
          const bNaN = strictNaN(b.index);
          if (aNaN || bNaN) {
              return (a.index < b.index ? -1 : a.index > b.index ? 1 : 0) * sortDir;;
          }
          return (+a.index - +b.index) * sortDir;
      })
    }
    if (categoryColumn?.sort) {
      const sortDir = categoryColumn.sort === "desc" ? -1 : 1;
      keys.sort((a, b) => {
          const aNaN = strictNaN(a);
          const bNaN = strictNaN(b);
          if (aNaN || bNaN) {
              return (a < b ? -1 : a > b ? 1 : 0) * sortDir;;
          }
          return (+a - +b) * sortDir;
      })
    }

    return { data, keys };
  }, [props.viewData, indexColumn, dataColumns, categoryColumn]);

  const colors = React.useMemo(() => {
    let colors = [];

    if (props.colors?.type === "palette") {
      colors = props.colors?.value || [];
    }
    else if (props.colors?.type === "scheme") {
      colors = getColorRange(props.colors.scheme, dataFromProps.keys?.length);
    }
    return props.colors?.reverse ? [...colors].reverse() : colors;
  }, [props.colors, dataFromProps.keys?.length]);

// console.log("PieGraphWrapper::dataFromProps", dataFromProps)

  const {
    publishHoverData: publish,
    hoverProvider: provider,
    actions
  } = props;

  const highlights = React.useMemo(() => {

    const hhlActions = actions.filter(a => a.action === "hover_highlight");

    if (indexColumn && categoryColumn) {
      return hhlActions.reduce((a, c) => {
        if (c.column === indexColumn.key) {
          for (const v of c.value) {
            a.push({
              type: "index",
              value: v
            })
          }
        }
        else if (c.column === categoryColumn.key) {
          for (const v of c.value) {
            a.push({
              type: "key",
              value: v
            })
          }
        }
        return a;
      }, [])
    }
    else if (indexColumn && dataColumns.length) {
      return hhlActions.reduce((a, c) => {
        if (c.column === indexColumn.key) {
          for (const v of c.value) {
            a.push({
              type: "index",
              value: v
            })
          }
        }
        else {
          for (const dc of dataColumns) {
            for (const v of c.value) {
              if (dc.key === c.column) {
                a.push({
                  type: "key",
                  value: dc.key
                })
              }
            }
          }
        }
        return a;
      }, [])
    }
    else if (categoryColumn && dataColumns.length) {
      return hhlActions.reduce((a, c) => {
        if (c.column === categoryColumn.key) {
          for (const v of c.value) {
            a.push({
              type: "key",
              value: v
            })
          }
        }
        else {
          for (const dc of dataColumns) {
            for (const v of c.value) {
              if (dc.key === c.column) {
                a.push({
                  type: "key",
                  value: dc.key
                })
              }
            }
          }
        }
        return a;
      }, []);
    }
    return [];

  }, [actions, indexColumn, dataColumns, categoryColumn]);

// console.log("PieGraphWrapper::highlights", highlights);

  const legend = React.useMemo(() => {
    return {
      ...props.legend,
      type: "categorical",
      colors: colors,
      colorsByKey: props.colorsByKey,
      categories: dataFromProps.keys,
      // Row layout when the legend sits above/below the chart (top/bottom —
      // full width available); column stack when it sits beside it (left/right).
      orientation: ["right", "left"].includes(props.legend.position || "right") ? "vertical" : "horizontal"
    };
  }, [props.legend, colors, props.colorsByKey, dataFromProps.keys]);

  const onLegendEnter = React.useMemo(() => {
    if (!publish || !provider) return null;
    return key => {
      publish({
        action: "hover_publish",
        column: provider.args?.column,
        value: key
      })
    }
  }, [publish, provider]);

  const onLegendLeave = React.useMemo(() => {
    if (!publish || !provider) return null;
    return () => publish(null);
  }, [publish, provider]);

  const InstantiatedLegend = React.useMemo(() => {
    return !legend.show ? null : (
      <Legend { ...legend } actions={ actions }
        onEnter={ onLegendEnter }
        onLeave={ onLegendLeave }/>
    )
  }, [legend, actions, onLegendEnter, onLegendLeave]);

  // See BarGraph.jsx's useLegendSqueezeGuard usage for the full mechanism note.
  const containerRef = React.useRef(null);
  const legendRef = React.useRef(null);
  const squeezed = useLegendSqueezeGuard(containerRef, legendRef, {
    resetKey: legend.categories?.join("|"),
    enabled: legend.show && legend.type === "categorical"
  });
  const legendWrapClass = squeezed ? "flex items-center max-w-[40%] min-w-0 overflow-hidden" : "flex items-center";

  const onPieEnter = React.useMemo(() => {
    if (!publish || !provider) return null;
    if (provider.args?.column !== indexColumn?.key) return null;
    return (e, data) => {
      publish({
        action: "hover_publish",
        column: provider.args?.column,
        value: data.index
      })
    }
  }, [publish, provider, indexColumn]);

  const onPieLeave = React.useMemo(() => {
    if (!publish || !provider) return null;
    if (provider.args?.column !== indexColumn?.key) return null;
    return () => publish(null);
  }, [publish, provider, indexColumn]);

  const onSliceEnter = React.useMemo(() => {
    if (!publish || !provider) return null;
    if (provider.args?.column === categoryColumn?.key) {
      return (e, data) => {
        publish({
          action: "hover_publish",
          column: provider.args?.column,
          value: data.key
        })
      }
    }
    if (dataColumns.length) {
      return (e, data) => {
        const dc = dataColumns.find(dc => dc.key === provider.args?.column);
        if (dc) {
          publish({
            action: "hover_publish",
            column: provider.args?.column,
            value: data.data[dc.key]
          })
        }
      }
    }
    return null;
  }, [publish, provider, categoryColumn, dataColumns]);

  const onSliceLeave = React.useMemo(() => {
    if (!publish || !provider) return null;
    if (provider.args?.column !== categoryColumn?.key) return null;
    return () => publish(null);
  }, [publish, provider, categoryColumn]);

  const isColumnLegend = isColumnLegendPosition(legend.position);

  return (
    <div className={ `w-full bg-inherit flex ${ isColumnLegend ? "flex-col" : "" }` } ref={ containerRef }>
      { !legend.show || !isTopLegend(legend.position) ? null :
        <div className={ `flex ${ legendRowJustify(legend.position) } shrink-0` } ref={ legendRef }>
          { InstantiatedLegend }
        </div>
      }
      { !legend.show || legend.position !== "left" ? null :
        <div className={ legendWrapClass } ref={ legendRef }>
          { InstantiatedLegend }
        </div>
      }
      { /* flex-1's flex-basis:0% only targets the CROSS axis (width) when the
         wrapper above is row-direction (no legend, or left/right) — safe there.
         In flex-col (top/bottom legend) the main axis flips to height, and
         flex-basis:0% would override this div's own explicit height. Use
         shrink-0 instead in that case so the configured height always wins. */ }
      <div className={ `bg-inherit min-w-0 ${ isColumnLegend ? "w-full shrink-0" : "flex-1" }` }
        style={ {
          height: `${ props.height }px`
        } }
      >
        <PieGraph { ...props }
          { ...dataFromProps }
          colors={ colors }
          highlights={ highlights }
          onPieEnter={ onPieEnter }
          onPieLeave={ onPieLeave }
          onSliceEnter={ onSliceEnter }
          onSliceLeave={ onSliceLeave }/>
      </div>
      { !legend.show || legend.position !== "right" ? null :
        <div className={ legendWrapClass } ref={ legendRef }>
          { InstantiatedLegend }
        </div>
      }
      { !legend.show || !isBottomLegend(legend.position) ? null :
        <div className={ `flex ${ legendRowJustify(legend.position) } shrink-0` } ref={ legendRef }>
          { InstantiatedLegend }
        </div>
      }
    </div>
  )
}

export const PieGraphOption = {
  type: "Pie Graph",
  GraphComp: "PieGraph",
  Component: PieGraphWrapper
}