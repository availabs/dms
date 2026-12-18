import React, { useMemo, useEffect, Fragment, useState } from "react";
import { SymbologyContext } from "../../";
import { MapContext} from "../../../section"
import {get, set} from "lodash-es";
import { ThemeContext } from "~/dms/packages/dms/src";
import { pluginControlsTheme } from "./PluginControls.theme";

export function SelectControl({ path, params = {} }) {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...pluginControlsTheme, ...(theme?.mapeditor?.pluginControls || {}) };
  //console.log("select control path::", path)
  const mctx = React.useContext(MapContext);
  const sctx = React.useContext(SymbologyContext);
  const ctx = mctx?.falcor ? mctx : sctx;
  const { state, setState } = ctx
  // console.log('select control params::', params)
  // console.log("select control state::", state)
//   console.log("select control value::", get(state, `${path}`))
// console.log("select control, state::", state)
  const defaultValue =
    params.default !== null && params.default !== undefined
      ? params.default
      : params?.options?.[0]?.value;
  return (
    <label className={t.fieldLabel}>
      <div className={t.fieldRow}>
        <select
          className={t.select}
          value={get(state, `${path}`, defaultValue)}
          onChange={(e) =>
            setState((draft) => {
              set(draft, `${path}`, e.target.value);
            })
          }
        >
          {(params?.options || []).map((opt, i) => {
            return (
              <option key={i} value={opt.value}>
                {opt.name}
              </option>
            );
          })}
        </select>
      </div>
    </label>
  );
}

export function MultiSelectControl({ path, params = {} }) {
  const mctx = React.useContext(MapContext);
  const sctx = React.useContext(SymbologyContext);
  const ctx = mctx?.falcor ? mctx : sctx;
  const { state, setState } = ctx;
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI || {};
  const t = { ...pluginControlsTheme, ...(theme?.mapeditor?.pluginControls || {}) };

  const defaultValue =
    params.default !== null && params.default !== undefined
      ? params.default
      : params?.options?.[0]?.value;

  const curValue = useMemo(() => {
    return get(state, `${path}`, defaultValue);
  }, [state]);

  const selectedValues = Array.isArray(curValue) ? curValue : curValue ? [curValue] : [];

  const toggleValue = (val) => {
    const next = selectedValues.some(v => v.value === val.value)
      ? selectedValues.filter(v => v.value.toString() !== val.value.toString())
      : [...selectedValues, val];
    setState((draft) => { set(draft, `${path}`, next); });
  };

  return (
    <label className={t.fieldLabel}>
      <div className={t.fieldColumn}>
        <div className={t.multiSelectTokens}>
          { params?.options?.length && selectedValues.map((v, i) => {
            const opt = params?.options.find(o => o?.value?.toString() === v?.value?.toString());
            return (
              <span key={i} className={t.multiSelectToken}>
                { opt?.label || v }
                {/* a span, not a button: this sits inside the <label>, whose first labelable child would take
                    every click on the label's empty space */}
                <span role="button" title="Remove" onClick={() => toggleValue(opt)} className={t.multiSelectTokenRemove}>
                  <Icon icon="XMark" className={t.multiSelectTokenRemoveIcon}/>
                </span>
              </span>
            )
          })}
        </div>
        <select
          className={t.multiSelectSelect}
          value=""
          onChange={e => {
            if (e.target.value){
             toggleValue(JSON.parse(e.target.value))}; 
            }
          }
        >
          <option value="">{ params.placeholder || "Select a value..." }</option>
          { params?.options
            .filter(opt => !selectedValues.includes(opt.value))
            .map((opt, i) => (
              <option key={i} value={JSON.stringify(opt)}>{ opt.label }</option>
            ))
          }
        </select>
      </div>
    </label>
  );
}

export function InputControl({ path, params = {} }) {
  //console.log("input control path::", path)
  // const mctx = React.useContext(MapContext);
  // const sctx = React.useContext(SymbologyContext);
  // const ctx = mctx?.falcor ? mctx : sctx;
  const { state, setState } = React.useContext(SymbologyContext);
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...pluginControlsTheme, ...(theme?.mapeditor?.pluginControls || {}) };
  //console.log('input control', params)

  const defaultValue =
    params.default !== null && params.default !== undefined
      ? params.default
      : params?.options?.[0]?.value;

  return (
    <label className={t.fieldLabel}>
      <div className={t.fieldRow}>
        <input
          className={t.input}
          value={get(state, `${path}`, defaultValue)}
          onChange={(e) =>
            setState((draft) => {
              set(draft, `${path}`, e.target.value);
            })
          }
        />
      </div>
    </label>
  );
}

export function RadioControl({ path, params = {} }) {
  // const mctx = React.useContext(MapContext);
  // const sctx = React.useContext(SymbologyContext);
  // const ctx = mctx?.falcor ? mctx : sctx;
  const { state, setState } = React.useContext(SymbologyContext);
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...pluginControlsTheme, ...(theme?.mapeditor?.pluginControls || {}) };

  const defaultValue =
    params.default !== null && params.default !== undefined
      ? params.default
      : params?.options?.[0]?.value;

  return (
    <label className={t.fieldLabel}>
      <div className={t.radioRow}>
        {params.options.map((opt) => (
          <span key={`${path}_opt_${opt.value}`} className={t.radioOption}>
            <input
              name={path}
              checked={get(state, `${path}`) === opt.value}
              type="radio"
              className={t.radioInput}
              value={opt.value}
              onChange={(e) =>
                setState((draft) => {
                  set(draft, `${path}`, opt.value);
                })
              }
            />
            <label
              htmlFor={"enableGroupedBy"}
              className={t.radioLabel}
            >
              {opt.name}
            </label>
          </span>
        ))}
      </div>
    </label>
  );
}

export function ToggleControl({path, params={title:""}}) {
  const { state, setState } = React.useContext(SymbologyContext);
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Switch } = UI || {};
  const t = { ...pluginControlsTheme, ...(theme?.mapeditor?.pluginControls || {}) };
  const defaultValue =
    params.default !== null && params.default !== undefined
      ? params.default
      : params?.options?.[0]?.value;

  const curValue = useMemo(() => {
    return get(state, `${path}`, defaultValue);
  }, [state]);

  return (
    <div className={t.toggleRow}>
      <Switch
        enabled={!!curValue}
        setEnabled={() => {
          setState(draft => {
            set(draft, `${path}`, !curValue);
          });
        }}
        size={'small'}
      />
    </div>
  )
}

export const pluginControlTypes = {
  select: SelectControl,
  text: InputControl,
  radio: RadioControl,
  multiselect: MultiSelectControl,
  toggle: ToggleControl,
};
