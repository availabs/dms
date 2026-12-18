/**
 * Lexical Theme Utilities
 *
 * Provides a LexicalThemeContext and hook for accessing the theme within lexical components.
 * This context is separate from the main ThemeContext to avoid circular imports.
 *
 * The editor entry point receives theme as a prop and provides it via LexicalThemeContext.
 * Plugin components use useLexicalTheme() to access the flat theme.
 */

import * as React from 'react';
import { lexicalTheme, buildLexicalInternalTheme } from './theme';

/**
 * Context for providing the DMS theme to lexical components.
 * This is populated by the editor entry point (index.tsx).
 */
export const LexicalThemeContext = React.createContext(null);

/**
 * Helper to get component theme from a theme object
 * (same logic as getComponentTheme from useTheme, inlined to avoid circular import)
 *
 * @param {Object} theme - The full theme object
 * @param {string} compType - Component type (e.g., 'lexical')
 * @param {number|string} activeStyleOrName - Either a numeric index or style name string
 * @returns {Object} - The resolved style object
 */
function getComponentTheme(theme, compType, activeStyleOrName) {
  if (!theme || !theme[compType]) return null;
  const componentTheme = theme[compType];
  const styles = componentTheme?.styles;

  if (!styles) {
    return componentTheme || {};
  }

  // If styleName is a string, look up by name
  if (typeof activeStyleOrName === 'string') {
    const styleIndex = styles.findIndex(s => s.name === activeStyleOrName);
    // If found, return that style; otherwise fall back to theme's activeStyle or 0
    if (styleIndex !== -1) {
      return styles[styleIndex];
    }
    // Fall through to use default activeStyle
  }

  // Use numeric index or theme's default activeStyle
  const finalActiveStyle = typeof activeStyleOrName === 'number'
    ? activeStyleOrName
    : componentTheme.options?.activeStyle ?? 0;
  return styles[finalActiveStyle] || styles[0] || {};
}

/**
 * Get the flat lexical theme from a theme object.
 * Merges textSettings headings into the lexical theme when available.
 *
 * @param {Object} theme - The full theme object from ThemeContext
 * @param {string} [styleName] - Optional style name to look up (e.g., 'Dark', 'Annotation')
 * @returns {Object} - Flat theme object with underscore-separated keys
 */
export function getLexicalTheme(theme, styleName) {
  // Get the base style (style 0) — all other styles inherit from this
  const baseStyle = getComponentTheme(theme, 'lexical', 0) || lexicalTheme.styles[0];
  // Pass styleName to look up by name, or undefined to use theme's activeStyle
  const lexicalStyles = getComponentTheme(theme, 'lexical', styleName);
  const textStyles = getComponentTheme(theme, 'textSettings', 0);

  // If no theme or empty lexical styles, return default
  if (!lexicalStyles || Object.keys(lexicalStyles).length === 0) {
    return lexicalTheme.styles[0];
  }

  // Merge: base style first, then specific style overrides on top.
  // This replicates the old lodash.merge behavior where sparse styles
  // (like Annotation) inherit all properties from the default style.
  const mergedTheme = { ...baseStyle, ...lexicalStyles };

  // Apply textSettings headings only when the specific style doesn't define its own.
  // Styles like Annotation have carefully designed headings that should not be overridden.
  if (textStyles) {
    if (textStyles.h1 && !lexicalStyles.heading_h1) mergedTheme.heading_h1 = textStyles.h1;
    if (textStyles.h2 && !lexicalStyles.heading_h2) mergedTheme.heading_h2 = textStyles.h2;
    if (textStyles.h3 && !lexicalStyles.heading_h3) mergedTheme.heading_h3 = textStyles.h3;
    if (textStyles.h4 && !lexicalStyles.heading_h4) mergedTheme.heading_h4 = textStyles.h4;
    if (textStyles.h5 && !lexicalStyles.heading_h5) mergedTheme.heading_h5 = textStyles.h5;
    if (textStyles.h6 && !lexicalStyles.heading_h6) mergedTheme.heading_h6 = textStyles.h6;
  }

  // A style that recolours the text (a `Dark` style for dark bands) recolours the headings it doesn't define
  // too: otherwise they come from the base style or textSettings in the base colour, black on a black band
  // (design_to_live_page_round_2.md P6).
  if (lexicalStyles !== baseStyle) {
    const styleColor = textColorOf(lexicalStyles);
    if (styleColor && styleColor !== textColorOf(baseStyle)) {
      HEADING_KEYS.forEach(k => {
        if (!lexicalStyles[k] && mergedTheme[k]) mergedTheme[k] = withTextColor(mergedTheme[k], styleColor);
      });
    }
  }

  return mergedTheme;
}

const HEADING_KEYS = ['heading_h1', 'heading_h2', 'heading_h3', 'heading_h4', 'heading_h5', 'heading_h6'];

// A Tailwind text-COLOUR class, unprefixed (`text-[#f4f0e6]`, `text-white`, `text-zinc-100/90`,
// `text-[var(--ink)]`); sizes (`text-lg`, `text-[3.25rem]`) and alignments don't match.
const TEXT_COLOR = /^text-(\[(#|rgba?\(|hsla?\(|oklch\(|color:|var\()[^\]]*\]|white|black|inherit|current|transparent|(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(\/\d+)?$/;

// The text colour a lexical style sets for its body: the last colour class of its shell, view container or paragraph.
export function textColorOf(style) {
  if (!style) return null;
  for (const key of ['editorShell', 'editorViewContainer', 'paragraph']) {
    const color = String(style[key] || '').split(/\s+/).filter(c => TEXT_COLOR.test(c)).pop();
    if (color) return color;
  }
  return null;
}

// `classes` with its unprefixed text-colour classes replaced by `color`.
export function withTextColor(classes, color) {
  const kept = String(classes || '').split(/\s+/).filter(c => c && !TEXT_COLOR.test(c));
  return [...kept, color].join(' ');
}

/**
 * Get nested lexical theme from a theme object.
 * Converts the flat theme to nested format for LexicalComposer.
 *
 * @param {Object} theme - The full theme object from ThemeContext
 * @param {string} [styleName] - Optional style name to look up
 * @returns {Object} - Nested theme object for LexicalComposer
 */
export function getLexicalInternalTheme(theme, styleName) {
  const flatTheme = getLexicalTheme(theme, styleName);
  return buildLexicalInternalTheme(flatTheme);
}

/**
 * Hook to get the flat lexical theme from LexicalThemeContext.
 * Use this in plugin components to access theme styles.
 *
 * @returns {Object} - Flat theme object with underscore-separated keys
 */
export function useLexicalTheme() {
  const contextTheme = React.useContext(LexicalThemeContext);
  return getLexicalTheme(contextTheme);
}

export default getLexicalTheme;
