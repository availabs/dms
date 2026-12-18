/**
 * Markdown → the Lexical editor state a Rich Text section stores (`element-data.text`), outside a browser.
 *
 * For writers with no editor at hand: an agent's `section_add` (@availabs/dms-mcp), a build script. It runs
 * Lexical itself (headless) with the stock markdown transformers, so what comes out is what the page editor
 * would have serialized, and opens and edits there. Plain JS and only `lexical` / `@lexical/*` imports, so Node
 * loads it with no bundler.
 *
 * Covered: headings (#–######), paragraphs, **bold**, *italic*, ~~strike~~, `code`, links, bullet and numbered
 * lists (nested by indent), > quotes, fenced code, --- rules and images by URL (![alt](https://…)). Not covered:
 * tables and raw HTML (HTML is kept as text, never markup).
 *
 * Two of the editor's own elements, in a brace syntax Markdown doesn't otherwise use:
 *   [Order now](/order){button}             a button (the editor's Insert Button): the theme's first button style
 *   [Order now](/order){button=primary}     … in the theme's `button.styles` style named `primary`
 *   {style=eyebrow} Fresh from the oven     a paragraph in a named text style (the editor's /Style: menu): a key
 *                                           of the theme's `textSettings` (eyebrow, caption, label, …)
 * The names aren't checked here (no theme at hand): a writer that has the theme checks them (dms-mcp section_add).
 *
 * Images, rules, buttons and styled paragraphs are the editor's own node types (`image`, `horizontalrule`,
 * `button`, `styled-paragraph`; editor/nodes/InlineImageNode.tsx, ButtonNode.tsx, StyledParagraphNode.ts and
 * @lexical/react's HorizontalRuleNode), declared here as small stand-ins that serialize to the same JSON: the
 * editor's classes import React and TypeScript, which Node can't load.
 */
import { createHeadlessEditor } from '@lexical/headless';
import { $convertFromMarkdownString, TRANSFORMERS } from '@lexical/markdown';
import { HeadingNode, QuoteNode } from '@lexical/rich-text';
import { ListNode, ListItemNode } from '@lexical/list';
import { LinkNode, AutoLinkNode } from '@lexical/link';
import { CodeNode, CodeHighlightNode } from '@lexical/code';
import { DecoratorNode, ParagraphNode, $applyNodeReplacement } from 'lexical';

// The empty nested editor an image's caption holds (InlineImageNode: `this.__caption.toJSON()`).
const EMPTY_CAPTION = {
  editorState: { root: { children: [], direction: null, format: '', indent: 0, type: 'root', version: 1 } },
};

class ImageStandIn extends DecoratorNode {
  static getType() { return 'image'; }
  static clone(node) { return new ImageStandIn(node.__src, node.__altText, node.__key); }
  static importJSON(json) { return new ImageStandIn(json.src, json.altText); }
  constructor(src, altText, key) {
    super(key);
    this.__src = src;
    this.__altText = altText || '';
  }
  createDOM() { return null; }
  updateDOM() { return false; }
  decorate() { return null; }
  isInline() { return true; }
  exportJSON() {
    // the shape InlineImageNode.exportJSON writes for an image added with no size or caption
    return {
      altText: this.__altText, caption: EMPTY_CAPTION, height: 0, position: 'full', showCaption: false,
      src: this.__src, type: 'image', version: 1, width: 0, fileUploadInfo: null, fileName: undefined,
    };
  }
}

class RuleStandIn extends DecoratorNode {
  static getType() { return 'horizontalrule'; }
  static clone(node) { return new RuleStandIn(node.__key); }
  static importJSON() { return new RuleStandIn(); }
  createDOM() { return null; }
  updateDOM() { return false; }
  decorate() { return null; }
  exportJSON() { return { type: 'horizontalrule', version: 1 }; }
}

// A button as ButtonNode.exportJSON writes one the Insert Button dialog made: navigates to `path`, `style` a name
// of the theme's button.styles ('' = the theme's first).
class ButtonStandIn extends DecoratorNode {
  static getType() { return 'button'; }
  static clone(node) { return new ButtonStandIn(node.__linkText, node.__path, node.__style, node.__key); }
  static importJSON(json) { return new ButtonStandIn(json.linkText, json.path, json.style); }
  constructor(linkText, path, style, key) {
    super(key);
    this.__linkText = linkText || '';
    this.__path = path || '';
    this.__style = style || '';
  }
  createDOM() { return null; }
  updateDOM() { return false; }
  decorate() { return null; }
  isInline() { return true; }
  exportJSON() {
    return {
      type: 'button', version: 1, linkText: this.__linkText, keepSearchParams: false, path: this.__path,
      style: this.__style || undefined, actionType: 'navigate', icon: '',
    };
  }
}

// A paragraph in a named text style, as StyledParagraphNode.exportJSON writes it: `styleKey` a key of the theme's
// textSettings (the node renders that key's classes in place of the paragraph's).
class StyledParagraphStandIn extends ParagraphNode {
  static getType() { return 'styled-paragraph'; }
  static clone(node) { return new StyledParagraphStandIn(node.__styleKey, node.__key); }
  static importJSON(json) { const n = new StyledParagraphStandIn(json.styleKey); return typeof n.updateFromJSON === "function" ? n.updateFromJSON(json) : n; }
  constructor(styleKey, key) {
    super(key);
    this.__styleKey = styleKey || '';
  }
  exportJSON() { return { ...super.exportJSON(), type: 'styled-paragraph', version: 1, styleKey: this.__styleKey }; }
}

// Only http(s) and site-relative addresses: a `javascript:` or `data:` source is left as text.
const SAFE_URL = /^(https?:\/\/|\/(?!\/))/i;

const IMAGE = {
  dependencies: [ImageStandIn],
  export: () => null,
  importRegExp: /!\[([^[\]]*)\]\(([^()\s]+)(?:\s+"[^"]*")?\)/,
  regExp: /!\[([^[\]]*)\]\(([^()\s]+)(?:\s+"[^"]*")?\)$/,
  replace: (textNode, match) => {
    const [, altText, src] = match;
    if (!SAFE_URL.test(src)) return;
    textNode.replace($applyNodeReplacement(new ImageStandIn(src, altText)));
  },
  trigger: ')',
  type: 'text-match',
};

const HR = {
  dependencies: [RuleStandIn],
  export: () => null,
  regExp: /^(---|\*\*\*|___)\s?$/,
  replace: (parentNode) => { parentNode.replace(new RuleStandIn()); },
  type: 'element',
};

// `{button}` / `{button=<style name>}` right after a link: the name runs to the brace, so it may have spaces.
const BUTTON_SUFFIX = String.raw`\{button(?:\s*=\s*([^{}]*))?\}`;
const unquote = (v) => String(v ?? '').trim().replace(/^(["'])(.*)\1$/, '$2').trim();

const BUTTON = {
  dependencies: [ButtonStandIn],
  export: () => null,
  importRegExp: new RegExp(String.raw`\[([^[\]]+)\]\(([^()\s]+)\)` + BUTTON_SUFFIX),
  regExp: new RegExp(String.raw`\[([^[\]]+)\]\(([^()\s]+)\)` + BUTTON_SUFFIX + '$'),
  replace: (textNode, match) => {
    const [, text, path, style] = match;
    if (!SAFE_LINK.test(path)) return;
    textNode.replace($applyNodeReplacement(new ButtonStandIn(text.trim(), path, unquote(style))));
  },
  trigger: '}',
  type: 'text-match',
};

// `{style=<textSettings key>} text`: the line is a paragraph in that text style.
const STYLED = {
  dependencies: [StyledParagraphStandIn],
  export: () => null,
  regExp: /^\{style\s*=\s*([^{}]+)\}\s*/,
  replace: (parentNode, children, match) => {
    const key = unquote(match[1]);
    if (!key) return false;
    const node = new StyledParagraphStandIn(key);
    node.append(...children);
    parentNode.replace(node);
    return undefined;
  },
  type: 'element',
};

// Buttons before links (a button is a link with a suffix: the first transformer wins a tie); images before links:
// `![a](u)` contains `[a](u)`.
const ALL = [HR, STYLED, BUTTON, IMAGE, ...TRANSFORMERS];

const NODES = [HeadingNode, QuoteNode, ListNode, ListItemNode, LinkNode, AutoLinkNode, CodeNode, CodeHighlightNode,
  ImageStandIn, RuleStandIn, ButtonStandIn, StyledParagraphStandIn];

/**
 * The serialized editor state for `markdown`: `{ root: { children: [...], type: 'root', ... } }`.
 * Links whose address isn't http(s), mailto, tel, a site path or a #anchor are kept as plain text.
 */
export function markdownToLexical(markdown) {
  const editor = createHeadlessEditor({ namespace: 'markdown', nodes: NODES, onError: (e) => { throw e; } });
  editor.update(() => { $convertFromMarkdownString(listIndents(String(markdown ?? '')), ALL, undefined, false); }, { discrete: true });
  const state = editor.getEditorState().toJSON();
  dropUnsafeLinks(state.root);
  return state;
}

// Lexical nests a list item by four spaces; Markdown is often written with two (or three under a number). A list
// item's level is how many shallower items it sits under, whatever their widths. Fenced code is left alone.
function listIndents(text) {
  let fenced = false;
  let stack = []; // the indent widths of the open list levels
  return text.split('\n').map((line) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (fenced) return line;
    const m = /^([ \t]*)([-*+]|\d+[.)])\s/.exec(line);
    if (!m) {
      if (line.trim() && !/^\s/.test(line)) stack = []; // a paragraph ends the list
      return line;
    }
    const width = m[1].replace(/\t/g, '    ').length;
    while (stack.length && stack[stack.length - 1] >= width) stack.pop();
    const level = stack.length;
    stack.push(width);
    return '    '.repeat(level) + line.slice(m[1].length);
  }).join('\n');
}

const SAFE_LINK = /^(https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i;

// a link with an unsafe address becomes its text
function dropUnsafeLinks(node) {
  if (!Array.isArray(node?.children)) return;
  node.children = node.children.flatMap((c) => {
    if ((c.type === 'link' || c.type === 'autolink') && !SAFE_LINK.test(String(c.url || ''))) return c.children || [];
    dropUnsafeLinks(c);
    return [c];
  });
}

/**
 * A stored editor state read back as Markdown, for showing a section to a writer who works in Markdown. It walks
 * the JSON, so it reads any section, also one an author has since edited: the editor's own nodes it knows
 * (styled paragraphs, buttons, safe links, …) come out as their Markdown; others as their text, or `[type]` when
 * they have none (an icon, a layout). Lossy: alignment, colours and styles aren't Markdown.
 */
export function lexicalToMarkdown(state) {
  const root = typeof state === 'string' ? JSON.parse(state)?.root : state?.root;
  return blocks(root?.children || [], 0).join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

const FORMAT = [[16, '`'], [1, '**'], [2, '*'], [4, '~~']];

function inline(nodes) {
  return (nodes || []).map((n) => {
    if (n.type === 'text' || n.type === 'code-highlight') {
      let t = String(n.text || '');
      for (const [bit, mark] of FORMAT) if ((n.format & bit) && t.trim()) t = `${mark}${t}${mark}`;
      return t;
    }
    if (n.type === 'linebreak') return '  \n';
    if (n.type === 'tab') return '\t';
    if (['link', 'safe-link', 'autolink'].includes(n.type)) return `[${inline(n.children)}](${n.url || ''})`;
    if (n.type === 'image') return `![${n.altText || ''}](${n.src || ''})`;
    if (n.type === 'button') return `[${n.linkText || ''}](${n.path || ''}){button${n.style ? `=${n.style}` : ''}}`;
    if (Array.isArray(n.children)) return inline(n.children);
    return n.text || `[${n.type}]`;
  }).join('');
}

function blocks(nodes, depth) {
  const out = [];
  for (const n of nodes || []) {
    switch (n.type) {
      case 'heading': out.push(`${'#'.repeat(+String(n.tag || 'h2').slice(1) || 2)} ${inline(n.children)}`); break;
      case 'paragraph': out.push(inline(n.children)); break;
      case 'styled-paragraph': out.push(n.styleKey ? `{style=${n.styleKey}} ${inline(n.children)}` : inline(n.children)); break;
      case 'quote': out.push(inline(n.children).split('\n').map((l) => `> ${l}`).join('\n')); break;
      case 'code': out.push('```' + (n.language || '') + '\n' + inline(n.children) + '\n```'); break;
      case 'horizontalrule': out.push('---'); break;
      case 'list': out.push(listLines(n, depth).join('\n')); break;
      default:
        if (Array.isArray(n.children) && n.children.some((c) => Array.isArray(c.children) || c.type === 'heading')) out.push(...blocks(n.children, depth));
        else if (Array.isArray(n.children) && n.children.length) out.push(inline(n.children));
        else out.push(n.text || `[${n.type}]`);
    }
  }
  return out.filter((b) => b !== '');
}

function listLines(list, depth) {
  const lines = [];
  let i = list.start || 1;
  for (const item of list.children || []) {
    const nested = (item.children || []).filter((c) => c.type === 'list');
    const own = (item.children || []).filter((c) => c.type !== 'list');
    if (own.length || !nested.length) {
      const mark = list.listType === 'number' ? `${i++}.` : (list.listType === 'check' ? `- [${item.checked ? 'x' : ' '}]` : '-');
      lines.push(`${'  '.repeat(depth)}${mark} ${inline(own)}`);
    }
    for (const sub of nested) lines.push(...listLines(sub, depth + 1));
  }
  return lines;
}

export default markdownToLexical;
