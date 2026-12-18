import React, { useContext , useMemo, Fragment}from 'react'
import { SymbologyContext } from '../..'
import { ThemeContext } from "~/dms/packages/dms/src"
import { toHex } from '../LayerManager/utils'
import { get } from 'lodash-es'


import { pluginControlTypes } from './PluginControls'
import { pluginControlsTheme } from './PluginControls.theme'

export function StyledControl ({children}) {
  const { theme } = useContext(ThemeContext) || {};
  const t = { ...pluginControlsTheme, ...(theme?.mapeditor?.pluginControls || {}) };
  return (
    <div className={t.styledControl}>
      {children}
    </div>
  )
}

function PopoverControl ({values,title='',children}) {
  const filteredValues = values.filter(v => v.value !== null)
  const { UI, theme } = useContext(ThemeContext) || {};
  const { Popup, Icon, Button } = UI || {};
  const t = { ...pluginControlsTheme, ...(theme?.mapeditor?.pluginControls || {}) };

  const trigger = (
    <div className={t.popoverTrigger}>
      <div className={t.popoverTriggerValues}>
        {(filteredValues || []).map((v, i) => (
          <Fragment key={i}>
            {v.type === 'color' && <div className={t.popoverTriggerSwatch} style={{backgroundColor: toHex(v.value)}}/>}
            <div className={t.popoverTriggerValue}><span className={t.popoverTriggerValueText}>{v.type === 'color' ? toHex(v.value) : v.value}</span>{v.unit ? v.unit : ''} </div>
            <div className={t.popoverTriggerSeparator}>{i < filteredValues.length - 1 ? '/' : ''}</div>
          </Fragment>
        ))}
      </div>
      <div className={t.popoverTriggerCaretWrapper}>
        <Icon icon="ChevronDown" className={t.popoverTriggerCaret}/>
      </div>
    </div>
  );

  return (
    <StyledControl>
      <Popup button={trigger}>
        {({ setOpen }) => (
          <div className={t.popoverPanel}>
            <div className={t.popoverHeader}>
              <div className={t.popoverTitle}>
                {title}
              </div>
              <Button activeStyle="iconInline" title="Close" onClick={() => setOpen(false)}>
                <Icon icon="XMark" className={t.popoverCloseIcon}/>
              </Button>
            </div>
            <div className={t.popoverBody}>
              {children}
            </div>
          </div>
        )}
      </Popup>
    </StyledControl>
  )
}

function SimpleControlWrapper ({label, controls}) {
  const { theme } = useContext(ThemeContext) || {};
  const t = { ...pluginControlsTheme, ...(theme?.mapeditor?.pluginControls || {}) };
  return (
    <>
      <div className={t.inlineLabel}>{label}</div>
      <div className={t.controlCell}>
        <StyledControl>
          {controls
            ?.map((c,i) => {
              const Control = pluginControlTypes[c.type] || pluginControlTypes['simple'];
              return <Control key={i} path={c.path} datapath={c.datapath} params={c.params} />
          })}
        </StyledControl>
      </div>
    </>
  )
}

function FullWidthWrapper({ label, controls }) {
  const { theme } = useContext(ThemeContext) || {};
  const t = { ...pluginControlsTheme, ...(theme?.mapeditor?.pluginControls || {}) };
  return (
    <>
      <div className={t.fullWidthCell}>
          {controls?.map((c, i) => {
            const Control = pluginControlTypes[c.type] || pluginControlTypes["simple"];
            return (
              <Control
                key={i}
                path={c.path}
                datapath={c.datapath}
                params={c.params}
              />
            );
          })}

      </div>
    </>
  );
}

function PopoverControlWrapper (props) {
  const {label, controls} = props;
  const { state, setState } = React.useContext(SymbologyContext);
  const { theme } = useContext(ThemeContext) || {};
  const t = { ...pluginControlsTheme, ...(theme?.mapeditor?.pluginControls || {}) };
  const values = useMemo(() => {
    return controls.map(c => {
      const pathBase =
        c.params?.version === "interactive"
          ? `symbology.layers[${state.symbology.activeLayer}]${c.params.pathPrefix}`
          : `symbology.layers[${state.symbology.activeLayer}]`;

      const identity = d => d
      let format = c?.params?.format || identity
      let value = format(get(state, `${pathBase}.${c.path}`, ''))
      return {
        type: c?.type,
        unit: c?.unit,
        value: value
      }
    })
  }, [state,controls])
  return (
    <>
      <div className={t.popoverLabel}>{label}</div>
      <div className={t.controlCell}>
        <PopoverControl
          values={values}
          title={label}
        >
          {controls.map((c,i) => {
            const Control = pluginControlTypes[c.type] || pluginControlTypes['simple']
            return <Control key={i} path={c.path} datapath={c.datapath}  params={c.params}/>
          })}
        </PopoverControl>
      </div>
    </>
  )
}

export const wrapperTypes = {
  'popover': PopoverControlWrapper,
  'inline': SimpleControlWrapper,
  'full-width': FullWidthWrapper
}
