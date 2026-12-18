import React, { useContext , useMemo, Fragment}from 'react'
import {SymbologyContext} from '../../'
import { ThemeContext } from "~/dms/packages/dms/src"
import { toHex } from '../LayerManager/utils'
import { get, set } from 'lodash-es'


import {controlTypes } from './Controls'
import { controlsTheme } from './Controls.theme'

export function StyledControl ({children}) {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };
  return (
    <div className={t.styledControl}>
      {children}
    </div>
  )
}

function PopoverControl ({values,title='',children}) {
  const filteredValues = values.filter(v => v.value !== null)
  const { UI, theme } = useContext(ThemeContext) || {};
  const { Popup, Button, Icon } = UI || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };

  // a div, not UI.Button: Popup clones its trigger with a ref and reads its className
  const trigger = (
    <div className={t.popoverTrigger}>
      <div className={t.popoverValues}>
        {(filteredValues || []).map((v, i) => (
          <Fragment key={i}>
            {v.type === 'color' && <div className={t.popoverColorSwatch} style={{backgroundColor: toHex(v.value)}}/>}
            <div className={t.popoverValue}><span className={t.popoverValueText}>{v.type === 'color' ? toHex(v.value) : v.value}</span>{v.unit ? v.unit : ''} </div>
            {i < filteredValues.length - 1 && <div className={t.popoverSeparator}>/</div>}
          </Fragment>
        ))}
      </div>
      <div className={t.popoverCaretWrapper}>
        <Icon icon="ChevronDown" className={t.popoverCaretIcon}/>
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
              <Button
                activeStyle="iconInline"
                title="Close"
                onClick={() => setOpen(false)}
              >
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

function SimpleControlWrapper ({ label, controls }) {
  const { state, setState } = React.useContext(SymbologyContext);
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };

  return (
    <div className={t.wrapperRow}>
      <div className={t.wrapperLabel}>{label}</div>
      <div className={t.wrapperControls}>
        <StyledControl>
          { controls.map((c, i) => {
              const { type, ...rest } = c;
              const Control = controlTypes[type] || controlTypes['simple'];
              return <Control key={ i } { ...rest }/>
            })
          }
        </StyledControl>
      </div>
    </div>
  )
}

// Full width (Interactive Filters): the control draws its own label line, so no label here.
function FullWidthWrapper({ label, controls }) {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };
  return (
    <div className={t.wrapperFullWidth}>
      { controls.map((c, i) => {
          const { type, ...rest } = c;
          const Control = controlTypes[type] || controlTypes['simple'];
          return <Control key={ i } { ...rest }/>
        })
      }
    </div>
  );
}

// popover header titles for the rows that have no label of their own (filter group, view group)
const popoverTitles = {
  filterGroupControl: 'Filter group',
  viewGroupControl: 'View group',
}

function PopoverControlWrapper (props) {
  const {label, controls} = props;
  const { state, setState } = React.useContext(SymbologyContext);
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
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...controlsTheme, ...(theme?.mapeditor?.controls || {}) };
  return (
    <div className={t.wrapperRow}>
      <div className={t.wrapperLabel}>{label}</div>
      <div className={t.wrapperControls}>
        <PopoverControl
          values={values}
          title={label || popoverTitles[values[0]?.type] || ''}
        >
          { controls.map((c, i) => {
              const { type, ...rest } = c;
              const Control = controlTypes[type] || controlTypes['simple'];
              return <Control key={ i } { ...rest }/>
            })
        }
        </PopoverControl>
      </div>
    </div>
  )
}

export const wrapperTypes = {
  'popover': PopoverControlWrapper,
  'inline': SimpleControlWrapper,
  'full-width': FullWidthWrapper
}
