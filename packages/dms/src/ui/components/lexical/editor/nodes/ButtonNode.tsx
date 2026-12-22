/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import type {
  DOMConversionMap,
  DOMConversionOutput,
  DOMExportOutput,
  EditorConfig,
  LexicalEditor,
  LexicalNode,
  NodeKey,
  Spread,
  SerializedDecoratorNode,
} from 'lexical';
import {useLexicalEditable} from '@lexical/react/useLexicalEditable';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {DecoratorNode} from 'lexical';

import * as React from 'react';
import {useLocation, useNavigate} from 'react-router'
import {InsertButtonDialog} from "../plugins/ButtonPlugin";
import useModal from "../hooks/useModal";
import { ThemeContext, getComponentTheme } from "../../../../useTheme";
import { resolveSubdomainPath } from "../../../../../utils/subdomainPath";
import { resolveMountPath } from "../../../../../utils/mountPath";
import { scrollToAnchor } from "../../../../../utils/sectionAnchor";
import { MountContext } from "../../../../mountContext";
import { useCarryPageVariables } from '../../../../useCarryPageVariables';
import { usePageActionsContext } from "../context/usePageActionsContext";

/**
 * Resolve which `button.styles[]` variant a button node should render with.
 *
 * Picks the active theme's matching style by name. Falls back to the
 * theme's first style (styles[0].name) when the node carries a legacy
 * style name from the pre-theme-integration era (e.g. 'primary',
 * 'secondary', 'primarySmall', 'whiteSmall'). Logs once per unknown
 * legacy name so the migration path is discoverable in devtools.
 */
const _warnedLegacyStyles = typeof Set !== 'undefined' ? new Set<string>() : null;
export function resolveButtonStyleName(
  themeButton: { styles?: Array<{ name?: string }> } | undefined,
  storedStyle: string | undefined,
): string {
  const styles = themeButton?.styles || [];
  if (!styles.length) return storedStyle || 'default';
  const matches = styles.some(s => s?.name === storedStyle);
  if (matches) return storedStyle as string;
  const fallback = styles[0]?.name || 'default';
  if (storedStyle && _warnedLegacyStyles && !_warnedLegacyStyles.has(storedStyle)) {
    _warnedLegacyStyles.add(storedStyle);
    // eslint-disable-next-line no-console
    console.warn(
      `[Lexical Button] Stored style "${storedStyle}" is not a name in ` +
      `theme.button.styles[]. Rendering with "${fallback}" instead. ` +
      `Migrate legacy button data to a current style name to silence this warning.`
    );
  }
  return fallback;
}

// `sub://<subdomain>/<path>` cross-subdomain links resolve via utils/subdomainPath
// (moved there 2026-07-29 when dataItemsNav became a second consumer — see
// planning/tasks/current/nav-subdomain-links.md). BC: only `sub://` paths are affected.

function ButtonComponent({nodeKey, linkText, path, keepSearchParams, style, actionType, paramKey, paramValue, icon, isExternal}) {
  const isEditable = useLexicalEditable();
  const [editor] = useLexicalComposerContext();
  const [modal, showModal] = useModal();
  const location = useLocation();
  const navigate = useNavigate();
  // `sub://` first (may return an absolute cross-origin URL, which the mount
  // resolver leaves alone), then the current mount's baseUrl for site-absolute
  // paths — so one authored `/congestion_v2` works on every mount of its pattern.
  const { baseUrl: mountBaseUrl, siteRootPaths } = React.useContext(MountContext) || {};
  const resolvedPath = resolveMountPath(resolveSubdomainPath(path), mountBaseUrl, siteRootPaths);
  // `sub://` resolves to an absolute URL on this platform's own base domain, so
  // the absolute-ness alone can't tell an external site from a sibling product.
  // Remember which it was — see the navigation branch in handleClick.
  const isPlatformLink = typeof path === 'string' && path.startsWith('sub://');
  // keepSearchParams: true keeps the whole address; 'variables' keeps only the URL page variables
  // the destination page declares (utils/nav.js carryPageVariables), read at click time below
  const carry = useCarryPageVariables();
  const keepVariables = (keepSearchParams as unknown) === 'variables';
  const linkPath = keepVariables ? carry(resolvedPath, { link: true })
    : keepSearchParams ? `${resolvedPath}${location.search}` : resolvedPath;

  const { theme: fullTheme = {}, UI } = React.useContext(ThemeContext) || {};
  const { onSetPageParam } = usePageActionsContext();
  const Button = UI?.Button;

  // Pick the active style — falls back gracefully for legacy stored names.
  const activeStyle = resolveButtonStyleName(
    fullTheme?.button as { styles?: Array<{ name?: string }> } | undefined,
    style,
  );

  // Click target depends on mode:
  //   - editable → opens the InsertButtonDialog with the current node's values
  //   - view     → navigates: useNavigate for internal paths, window.open
  //                for external (http(s):// or //) so React Router doesn't
  //                try to route external URLs.
  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    if (isEditable) {
      showModal('Insert Button', (onClose) => (
        <InsertButtonDialog
          activeEditor={editor}
          onClose={onClose}
          initialValues={{linkText, keepSearchParams, path, style, actionType, paramKey, paramValue, icon, isExternal, nodeKey}}
        />
      ));
      return;
    }
    if (actionType === 'setParam') {
      if (paramKey && onSetPageParam) onSetPageParam(paramKey, paramValue);
      return;
    }
    if (!linkPath) return;
    // An in-page anchor (`[Visit us](#visit){button}`): scroll to the section whose `anchor` is `visit`
    // (utils/sectionAnchor.js), as Card's `#` links do, without a router navigation that could drop the page's
    // search params. The path is read as written: a mount base must not be glued to a bare `#visit`.
    if (typeof path === 'string' && path.startsWith('#')) {
      scrollToAnchor(path);
      return;
    }
    // Author-set "Is External" wins: new tab when on, same tab when off. Unset
    // (buttons saved before the toggle existed) falls through to the old
    // behaviour below, which the dialog also pre-selects via defaultIsExternal.
    if (isExternal === true) {
      window.open(linkPath, '_blank', 'noopener,noreferrer');
      return;
    }
    if (isExternal === false && /^(https?:)?\/\//.test(linkPath)) {
      window.location.assign(linkPath);
      return;
    }
    if (!/^(https?:)?\/\//.test(linkPath)) {
      navigate(linkPath);
    } else if (isPlatformLink) {
      // A `sub://` destination is another PRODUCT OF THIS PLATFORM, not an
      // external site — it only looks absolute because the scheme resolves
      // against the current base domain. Opening it in a new tab strands the
      // user with a pile of tabs while moving around one platform, so it gets
      // ordinary same-tab navigation. Not `navigate()`: it is still a different
      // origin, so react-router cannot route it.
      window.location.assign(linkPath);
    } else {
      // A genuinely external URL the author typed in full — new tab, as before.
      window.open(linkPath, '_blank', 'noopener,noreferrer');
    }
  };

  // Optional leading icon (registered Icon name, author-picked in the button
  // dialog). Its classes come from the button STYLE's optional `icon` key —
  // themes without one get a plain inline-size default.
  const t = getComponentTheme(fullTheme, 'button', activeStyle);
  const Icon = UI?.Icon;
  const iconEl = icon && Icon
    ? <Icon icon={icon} className={t?.icon || 'inline-block size-3.5 shrink-0'} />
    : null;

  // Belt-and-braces: if UI.Button isn't available (e.g. node rendered
  // outside a ThemeContext provider) fall back to a span with the theme's
  // button class string. Same brand skin, different element.
  if (!Button) {
    return (
      <>
        <span className={t?.button || ''} onClick={handleClick}>
          {iconEl}{linkText || 'submit'}
        </span>
        {modal}
      </>
    );
  }

  return (
    <>
      <Button activeStyle={activeStyle} onClick={handleClick}>
        {iconEl}{linkText || 'submit'}
      </Button>
      {modal}
    </>
  );
}
export interface ButtonPayload {
    linkText: string;
    keepSearchParams: boolean;
    path: string;
    style?: string;
    actionType?: 'navigate' | 'setParam';
    paramKey?: string;
    paramValue?: string;
    icon?: string;
    isExternal?: boolean;
}

export type SerializedButtonNode = Spread<
  {
    linkText: string;
    keepSearchParams: boolean;
    path: string;
    style: string;
    actionType?: 'navigate' | 'setParam';
    paramKey?: string;
    paramValue?: string;
    icon?: string;
    isExternal?: boolean;
  },
  SerializedDecoratorNode
>;

function convertButtonElement(
  domNode: HTMLElement,
): null | DOMConversionOutput {
  const linkText = domNode.innerText
  const path = domNode.getAttribute('href') //getAttribute('data-lexical-button');
  const style = domNode.getAttribute('data-lexical-button-style') || undefined;
  const actionType = domNode.getAttribute('data-lexical-button-action-type') || undefined;
  const paramKey = domNode.getAttribute('data-lexical-button-param-key') || undefined;
  const paramValue = domNode.getAttribute('data-lexical-button-param-value') || undefined;
  const icon = domNode.getAttribute('data-lexical-button-icon') || undefined;
  const target = domNode.getAttribute('target');
  const isExternal = target === '_blank' ? true : target === '_self' ? false : undefined;
  if (linkText) {
    const node = $createButtonNode({linkText, path, style, actionType, paramKey, paramValue, icon, isExternal});
    return {node};
  }
  return null;
}

export class ButtonNode extends DecoratorNode {
  __linkText: string;
  __keepSearchParams: boolean;
  __path: string;
  __style: string;
  __actionType: 'navigate' | 'setParam';
  __paramKey: string;
  __paramValue: string;
  __icon: string;
  __isExternal: boolean | undefined;

  static getType(): string {
    return 'button';
  }

  static clone(node: ButtonNode): ButtonNode {
    return new ButtonNode(node.__linkText, node.__keepSearchParams, node.__path, node.__style, node.__actionType, node.__paramKey, node.__paramValue, node.__icon, node.__isExternal, node.__key);
  }

  static importJSON(serializedNode): ButtonNode {
    const node = $createButtonNode({
      linkText: serializedNode.linkText,
      keepSearchParams: serializedNode.keepSearchParams,
      path: serializedNode.path,
      style: serializedNode.style,
      actionType: serializedNode.actionType,
      paramKey: serializedNode.paramKey,
      paramValue: serializedNode.paramValue,
      icon: serializedNode.icon,
      isExternal: serializedNode.isExternal,
    });

    return node;
  }

  exportJSON(): SerializedButtonNode {
    return {
      ...super.exportJSON(),
      type: 'button',
      version: 1,
      linkText: this.__linkText,
      keepSearchParams: this.__keepSearchParams,
      path: this.__path,
      style: this.__style,
      actionType: this.__actionType,
      paramKey: this.__paramKey,
      paramValue: this.__paramValue,
      icon: this.__icon,
      isExternal: this.__isExternal,
    };
  }

  constructor(linkText: string, keepSearchParams: boolean, path?: string, style?: string, actionType?: 'navigate' | 'setParam', paramKey?: string, paramValue?: string, icon?: string, isExternal?: boolean, key?: NodeKey) {
    super(key);
    this.__linkText = linkText;
    this.__keepSearchParams = keepSearchParams;
    this.__path = path;
    this.__style = style;
    this.__actionType = actionType || 'navigate';
    this.__paramKey = paramKey;
    this.__paramValue = paramValue;
    this.__icon = icon || '';
    this.__isExternal = isExternal;
  }

  createDOM(config: EditorConfig): HTMLElement {
    const element = document.createElement('span'); // or 'a', but span is safest for inline
    element.setAttribute('data-lexical-button', 'true');
    return element;
  }

  exportDOM(): DOMExportOutput {
    // HTML/PDF export: emit a clean <a> with the link text and a
    // data-lexical-button-style attribute so the round-trip
    // ($importDOM → $convertButtonElement) preserves the style choice.
    // Classes are intentionally NOT inlined — the live React render
    // (decorate()) owns styling via the brand theme; exporters or
    // downstream consumers can apply their own styling at conversion
    // time if they need it.
    const element = document.createElement('a');
    element.setAttribute('href', this.__path);
    element.setAttribute('data-lexical-button', 'true');
    if (this.__style) element.setAttribute('data-lexical-button-style', this.__style);
    if (this.__actionType === 'setParam') {
      element.setAttribute('data-lexical-button-action-type', this.__actionType);
      if (this.__paramKey) element.setAttribute('data-lexical-button-param-key', this.__paramKey);
      if (this.__paramValue) element.setAttribute('data-lexical-button-param-value', this.__paramValue);
    }
    if (this.__icon) element.setAttribute('data-lexical-button-icon', this.__icon);
    if (this.__isExternal === true) {
      element.setAttribute('target', '_blank');
      element.setAttribute('rel', 'noopener noreferrer');
    } else if (this.__isExternal === false) {
      element.setAttribute('target', '_self');
    }
    element.textContent = this.__linkText;
    return {element};
  }

  static importDOM(): DOMConversionMap | null {
    return {
      a: (domNode: HTMLElement) => {
        if (!domNode.hasAttribute('data-lexical-button')) {
          return null;
        }
        return {
          conversion: convertButtonElement,
          priority: 2,
        };
      },
    };
  }

  updateDOM(): false {
    return false;
  }

  getId(): string {
    return this.__id;
  }

  decorate(_editor: LexicalEditor, config: EditorConfig): JSX.Element {
    return (
      <ButtonComponent
        format={this.__format}
        nodeKey={this.getKey()}
        linkText={this.__linkText}
        keepSearchParams={this.__keepSearchParams}
        path={this.__path}
        style={this.__style}
        actionType={this.__actionType}
        paramKey={this.__paramKey}
        paramValue={this.__paramValue}
        icon={this.__icon}
        isExternal={this.__isExternal}
      />
    );
  }

  isInline(): true {
    return true;
  }
}

export function $createButtonNode(payload): ButtonNode {
  const {linkText, keepSearchParams, path, style, actionType, paramKey, paramValue, icon, isExternal} = payload
  return new ButtonNode(linkText, keepSearchParams, path, style, actionType, paramKey, paramValue, icon, isExternal);
}

export function $isButtonNode(
  node: ButtonNode | LexicalNode | null | undefined,
): node is ButtonNode {
  return node instanceof ButtonNode;
}
