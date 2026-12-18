// Markdown → the Rich Text section's stored editor state (dms-mcp section_add), and back (page_read).
import { describe, expect, test } from 'vitest';
import { markdownToLexical, lexicalToMarkdown } from './markdownToLexical';

const kinds = (node) => (node.children || []).map((c) => c.type + (c.tag ? `:${c.tag}` : ''));

describe('markdownToLexical', () => {
  test('blocks: headings, paragraphs, lists, quote, rule, code', () => {
    const s = markdownToLexical('# Title\n\nSome text.\n\n## Sub\n\n- a\n- b\n\n1. one\n\n> q\n\n---\n\n```js\nx()\n```');
    expect(s.root.type).toBe('root');
    expect(kinds(s.root)).toEqual(['heading:h1', 'paragraph', 'heading:h2', 'list:ul', 'list:ol', 'quote', 'horizontalrule', 'code']);
  });

  test('inline formats are the editor\'s bits (1 bold, 2 italic, 4 strike, 16 code)', () => {
    const p = markdownToLexical('**b** *i* ~~s~~ `c`').root.children[0];
    const byText = Object.fromEntries(p.children.filter((c) => c.text.trim()).map((c) => [c.text, c.format]));
    expect(byText).toEqual({ b: 1, i: 2, s: 4, c: 16 });
  });

  test('links: safe addresses kept, others become their text', () => {
    const p = markdownToLexical('[a](https://x.org) [b](/about) [c](mailto:x@y.z) [d](javascript:x) [e](data:text/html,x)').root.children[0];
    expect(p.children.filter((c) => c.type === 'link').map((c) => c.url)).toEqual(['https://x.org', '/about', 'mailto:x@y.z']);
    expect(p.children.map((c) => c.text ?? c.children?.[0]?.text).join('')).toBe('a b c d e');
  });

  test('images by address serialize as the editor\'s image node; unsafe sources stay text', () => {
    const [img] = markdownToLexical('![Logo](https://x.org/l.png)').root.children[0].children;
    expect(img).toMatchObject({ type: 'image', src: 'https://x.org/l.png', altText: 'Logo', position: 'full', showCaption: false, version: 1 });
    expect(img.caption.editorState.root.type).toBe('root');
    const bad = markdownToLexical('![x](javascript:alert(1))').root.children[0];
    expect(bad.children.some((c) => c.type === 'image')).toBe(false);
  });

  test('two-space nested lists nest', () => {
    const list = markdownToLexical('- a\n  - b\n- c').root.children[0];
    expect(list.children.length).toBe(3);
    expect(list.children[1].children[0].type).toBe('list');
  });

  test('buttons: a link with {button} or {button=<style>} is the editor\'s button node; unsafe addresses stay text', () => {
    const p = markdownToLexical('[Order now](/order){button=primary} [Menu](https://x.org/m){button} [a](/a) [x](javascript:x){button}').root.children[0];
    const buttons = p.children.filter((c) => c.type === 'button');
    expect(buttons).toEqual([
      { type: 'button', version: 1, linkText: 'Order now', keepSearchParams: false, path: '/order', style: 'primary', actionType: 'navigate', icon: '' },
      { type: 'button', version: 1, linkText: 'Menu', keepSearchParams: false, path: 'https://x.org/m', actionType: 'navigate', icon: '' },
    ]);
    expect(p.children.filter((c) => c.type === 'link').map((c) => c.url)).toEqual(['/a']);
    expect(p.children.some((c) => /javascript/.test(c.text || ''))).toBe(true);
    // a style name with a space
    expect(markdownToLexical('[Go](/go){button=default Buttons}').root.children[0].children[0].style).toBe('default Buttons');
  });

  test('{style=<key>} makes a styled paragraph (the /Style: menu\'s node), inline formats kept', () => {
    const [p, h] = markdownToLexical('{style=eyebrow} Fresh **from** the oven\n\n# Bread').root.children;
    expect(p).toMatchObject({ type: 'styled-paragraph', styleKey: 'eyebrow', version: 1 });
    expect(p.children.map((c) => [c.text, c.format])).toEqual([['Fresh ', 0], ['from', 1], [' the oven', 0]]);
    expect(h.type).toBe('heading');
  });

  test('HTML is text, never markup', () => {
    const p = markdownToLexical('<script>alert(1)</script>').root.children[0];
    expect(p.type).toBe('paragraph');
    expect(p.children[0].text).toBe('<script>alert(1)</script>');
  });
});

describe('lexicalToMarkdown', () => {
  test('round trip', () => {
    const md = '{style=eyebrow} New\n\n# Title\n\n[Order](/order){button=primary} [More](/more){button}\n\nA **b** and *i* [l](/x).\n\n![Logo](https://x.org/l.png)\n\n- one\n  - two\n- three\n\n1. a\n2. b\n\n> q\n\n---';
    expect(lexicalToMarkdown(markdownToLexical(md))).toBe(md);
  });

  test('editor-only nodes read as text or their type', () => {
    const state = { root: { type: 'root', children: [
      { type: 'styled-paragraph', children: [{ type: 'text', text: 'Hi', format: 0 }, { type: 'safe-link', url: '/a', children: [{ type: 'text', text: 'go', format: 0 }] }] },
      { type: 'icon', children: [] },
    ] } };
    expect(lexicalToMarkdown(state)).toBe('Hi[go](/a)\n\n[icon]');
  });
});
