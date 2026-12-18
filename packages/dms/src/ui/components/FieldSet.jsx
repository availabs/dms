import React from 'react'
import List from './List'
import Switch from './Switch'
import Button from './Button'
import Input, { ConfirmInput, Textarea } from './Input'
import { MultiSelectEdit } from './MultiSelect'

import {ThemeContext, getComponentTheme} from '../useTheme';
import {fieldTheme} from './FieldSet.theme';
import FieldLabel from './FieldLabel';

const Spacer = ({ children, ...props }) => <div >{children}</div>;

const componentRegistry = {
    Input,
    ConfirmInput,
    Textarea,
    List,
    MultiSelect: MultiSelectEdit,
    Switch,
    Button,
    Spacer
}

export default function FieldSetComp ({ components, className, activeStyle }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext);
    const theme = getComponentTheme(themeFromContext, 'field', activeStyle);

  return (
    <fieldset className={className || theme.fieldWrapper}>
      {
        components.map((c,i) => {
          let Comp = typeof c.type === 'function' ? c.type : (componentRegistry[c.type] || Input);
          // labelAccessory is a FieldComp concern (a node rendered alongside the
          // label, e.g. an inline "Forgot?" link) — keep it off the input element.
          // customTheme styles the field (FieldComp), not the control: passed on, it reached the DOM as an attribute
          const { labelAccessory, customTheme, ...compProps } = c;

          return (
            <FieldComp key={i} {...c} activeStyle={activeStyle}>
              <Comp {...compProps} type={c.input_type} />
            </FieldComp>
          )
        })
      }
    </fieldset>
  )
}

export function FieldComp  ({ label, description, children, customTheme, activeStyle, labelAccessory}) {
  const { theme: themeFromContext = {} } = React.useContext(ThemeContext);
  const theme = {
      ...getComponentTheme(themeFromContext, 'field', activeStyle),
      ...customTheme
  }
  // Generate an id so the <label htmlFor> still focuses the input on click —
  // the one behavior Headless's <Field> auto-wired that's worth preserving.
  // We thread it onto the first valid-element child via cloneElement; the
  // component then spreads it to its underlying <input>/<textarea>.
  const inputId = React.useId();
  let injected = false;
  const enhancedChildren = React.Children.map(children, child => {
    if (!injected && React.isValidElement(child) && !child.props.id) {
      injected = true;
      return React.cloneElement(child, { id: inputId });
    }
    return child;
  });

  return (
    <div className={theme.field}>
      {labelAccessory ? (
        <div className={theme?.labelRow}>
          {label && <FieldLabel htmlFor={inputId} activeStyle={theme?.labelStyle} text={label} />}
          {labelAccessory}
        </div>
      ) : (
        label && <FieldLabel htmlFor={inputId} activeStyle={theme?.labelStyle} text={label} />
      )}
      {description && <p className={theme?.description}>{description}</p>}
      {enhancedChildren}
    </div>
  )
}
