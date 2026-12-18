import React, { useContext, useMemo } from "react";
import { SymbologyContext } from "../../../";
import {ColumnSelectControl} from "./PopoverControls";
import { InteractiveFilterControl } from "../InteractiveFilterControl";
import { get, set } from 'lodash-es'
import { ThemeContext } from "~/dms/packages/dms/src";
import { popoverEditorTheme } from "./PopoverEditor.theme";

function PopoverEditor(props) {
  const { state, setState } = useContext(SymbologyContext);
  const { theme, UI } = useContext(ThemeContext) || {};
  const { Button } = UI;
  const t = { ...popoverEditorTheme, ...(theme?.mapeditor?.popoverEditor || {}) };

  const { layerType, selectedInteractiveFilterIndex } = useMemo(() => {
    return {
      selectedInteractiveFilterIndex: get(
        state,
        `symbology.layers[${state.symbology.activeLayer}]['selectedInteractiveFilterIndex']`
      ),
      layerType: get(state, `symbology.layers[${state.symbology.activeLayer}]['layer-type']`, 'fill'),
    }
  },[state])

  let layerPath = ``;
  if (layerType === "interactive") {
    layerPath = `['interactive-filters'][${selectedInteractiveFilterIndex}]`;
  }

  const { activeLayer } = useMemo(() => {
    const path =
      layerPath !== ""
        ? `symbology.layers[${state.symbology.activeLayer}].${layerPath}`
        : `symbology.layers[${state.symbology.activeLayer}]`;
    return {
      activeLayer: get(state, path),
    };
  }, [state]);

  // The "show on" choice writes the same path, with the same values, as the SelectControl it replaces.
  const hoverPath = layerType === 'interactive'
    ? `symbology.layers[${state.symbology.activeLayer}]${layerPath}.['hover']`
    : `symbology.layers[${state.symbology.activeLayer}].['hover']`;
  const hoverValue = get(state, hoverPath, '');
  const hoverOptions = [
    { value: '', name: 'None' },
    { value: 'hover', name: 'Hover' },
  ];

  return (
    activeLayer && (
      <div className={t.root}>
        {layerType === 'interactive' && <div className={t.interactiveFilterWrapper}>
          <InteractiveFilterControl path={"['interactive-filters']"} params={{enableBuilder: false}}/>
        </div>}
        <section className={t.section}>
          <div className={t.sectionHead}><p className={t.eyebrow}>popup</p></div>
          <div className={t.row}>
            <span className={t.rowLabel}>Show on</span>
            <div className={t.rowControl}>
              <span className={t.segWrap}>
                {hoverOptions.map((opt) => (
                  <Button
                    key={opt.value || 'none'}
                    activeStyle={(hoverValue || '') === opt.value ? 'segmentOn' : 'segment'}
                    onClick={() => setState(draft => {
                      set(draft, hoverPath, opt.value)
                    })}
                  >
                    {opt.name}
                  </Button>
                ))}
              </span>
            </div>
          </div>
        </section>
        {activeLayer.hover && (
          <ColumnSelectControl
            path={`['hover-columns']`}
            params={{
              version: layerType === 'interactive' ? 'interactive' : undefined,
              pathPrefix: layerPath
            }}
          />
        )}
      </div>
    )
  );
}

export default PopoverEditor;
