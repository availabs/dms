'use strict';
/**
 * What files may come in through an upload link or an import (agent-design-systems-full-method.md, P7): fonts
 * and images, recognised by their bytes, never by the name or the type a sender claims. And the SVG rule, shared
 * with theme drafts (plugins/themeRelease.js): an SVG is taken only when it is a plain drawing.
 */

// extension → { mime, kind, magic(bytes) }
const TYPES = {
  woff2: { mime: 'font/woff2', kind: 'font', magic: (b) => b.subarray(0, 4).toString('latin1') === 'wOF2' },
  woff: { mime: 'font/woff', kind: 'font', magic: (b) => b.subarray(0, 4).toString('latin1') === 'wOFF' },
  ttf: { mime: 'font/ttf', kind: 'font', magic: (b) => b.length >= 4 && (b.readUInt32BE(0) === 0x00010000 || b.subarray(0, 4).toString('latin1') === 'true') },
  otf: { mime: 'font/otf', kind: 'font', magic: (b) => b.subarray(0, 4).toString('latin1') === 'OTTO' },
  png: { mime: 'image/png', kind: 'image', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  jpg: { mime: 'image/jpeg', kind: 'image', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  gif: { mime: 'image/gif', kind: 'image', magic: (b) => /^GIF8[79]a$/.test(b.subarray(0, 6).toString('latin1')) },
  webp: { mime: 'image/webp', kind: 'image', magic: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  ico: { mime: 'image/x-icon', kind: 'image', magic: (b) => b.length >= 6 && b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0 },
  svg: { mime: 'image/svg+xml', kind: 'image', magic: (b) => looksLikeSvg(b) },
};
const ALIASES = { jpeg: 'jpg' };
const ACCEPTED = Object.keys(TYPES);

const extOf = (p) => { const e = (/\.([A-Za-z0-9]+)$/.exec(p || '')?.[1] || '').toLowerCase(); return ALIASES[e] || e; };

function looksLikeSvg(b) {
  const head = b.subarray(0, 4096).toString('utf8').replace(/^﻿/, '');
  // an XML declaration and comments may come first; the first element must be <svg
  const rest = head.replace(/^\s*(<\?xml[^?]*\?>\s*)?(<!--[\s\S]*?-->\s*)*/, '');
  return /^<svg[\s>]/i.test(rest);
}

/** The type of `bytes`, judged by their content: an extension from TYPES, or null. */
function sniff(bytes) {
  if (!bytes || !bytes.length) return null;
  for (const ext of ACCEPTED) if (TYPES[ext].magic(bytes)) return ext;
  return null;
}

/**
 * Why an SVG can't be taken, or [] when it is a plain drawing: no script, no event handler attributes, no
 * embedded HTML (foreignObject), nothing loaded from elsewhere (every href / src is "#…" or an image data: URL,
 * every CSS url() is "#…"), no @import, no DOCTYPE or entities, no stylesheet instruction, no animation that
 * sets a link. Opened on its own or drawn by <img>, such a file runs nothing and fetches nothing.
 */
function svgProblems(bytes) {
  const text = Buffer.isBuffer(bytes) ? bytes.toString('utf8') : String(bytes || '');
  const out = [];
  const add = (m) => { if (!out.includes(m)) out.push(m); };
  if (!looksLikeSvg(Buffer.from(text.slice(0, 4096)))) add('it does not start with an <svg> element');
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) add('it has a DOCTYPE or entity declarations');
  if (/<\?xml-stylesheet/i.test(text)) add('it loads a stylesheet');
  if (/javascript\s*:|vbscript\s*:/i.test(text)) add('it has a script URL');
  if (/@import/i.test(text)) add('its CSS has @import');
  for (const m of text.matchAll(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi)) {
    if (!m[2].startsWith('#')) { add('its CSS loads a file (url() other than "#id")'); break; }
  }
  for (const tag of text.matchAll(/<\s*([A-Za-z][\w.:-]*)([^>]*)>/g)) {
    const name = tag[1].toLowerCase().replace(/^[\w.-]+:/, '');
    const attrs = tag[2];
    if (['script', 'foreignobject', 'iframe', 'embed', 'object', 'handler', 'listener', 'audio', 'video', 'html', 'body'].includes(name)) add(`it has a <${name}> element`);
    if (name === 'set' || (/^animate/.test(name) && /attributeName\s*=\s*["']?\s*(xlink:)?href/i.test(attrs))) add('it animates a link');
    for (const a of attrs.matchAll(/(?:^|\s)([\w.:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
      const attr = a[1].toLowerCase();
      const value = a[3] ?? a[4] ?? a[5] ?? '';
      if (/^on/.test(attr.replace(/^[\w.-]+:/, ''))) add(`it has an event handler (${a[1]})`);
      if (/(^|:)(href|src)$/.test(attr)) {
        if (value.includes('&')) add(`a ${a[1]} value holds an entity`);
        else if (!value.startsWith('#') && !/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]*$/i.test(value)) add(`it links to ${value.slice(0, 60) || 'an empty address'} (only "#id" and image data: URLs)`);
      }
    }
  }
  return out;
}

/**
 * The checked file: { ext, mime, kind } when `bytes` are an accepted font or image (an SVG only when plain), else
 * throws a 400 naming what it is not.
 */
function classify(bytes, { name = 'the file' } = {}) {
  const ext = sniff(bytes);
  const fail = (m) => Object.assign(new Error(m), { status: 400, code: 'file_type' });
  if (!ext) throw fail(`${name} isn't a font (woff2, woff, ttf, otf) or an image (png, jpg, webp, gif, svg, ico).`);
  if (ext === 'svg') {
    const p = svgProblems(bytes);
    if (p.length) throw fail(`${name} is an SVG that can't be taken: ${p.slice(0, 4).join('; ')}. Remove that and send it again.`);
  }
  return { ext, mime: TYPES[ext].mime, kind: TYPES[ext].kind };
}

module.exports = { TYPES, ACCEPTED, extOf, sniff, svgProblems, classify, looksLikeSvg };
