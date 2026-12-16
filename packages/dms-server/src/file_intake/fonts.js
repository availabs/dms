'use strict';
/**
 * A font stylesheet (Google Fonts' css / css2, a Fontsource or Bunny stylesheet) read for its @font-face rules
 * (agent-design-systems-full-method.md, P7). Nothing in the stylesheet is kept but the faces' family, weight,
 * style and the font file each names; the files are fetched (each through the guard) and stored, and the
 * @font-face text handed back points at the stored copies.
 */

const MAX_FACES = 24;

const unquote = (s) => String(s || '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();

/**
 * The faces in `css`: [{ family, weight, style, display, unicodeRange, subset, src, format }], `src` resolved
 * against `base`. Only woff2 / woff / truetype / opentype sources; the first of each face's list that is one.
 * When the faces are labelled by subset (Google's `/* latin *\/` comments), only `latin` ones are kept.
 */
function parseFontCss(css, base) {
  const faces = [];
  const re = /(?:\/\*\s*([\w-]+)\s*\*\/\s*)?@font-face\s*\{([^}]*)\}/gi;
  for (const m of String(css || '').matchAll(re)) {
    const subset = m[1] || null;
    const body = m[2];
    const prop = (name) => { const x = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, 'i').exec(body); return x ? x[1].trim() : ''; };
    const family = unquote(prop('font-family'));
    let src = null, format = null;
    for (const s of prop('src').split(/,(?![^(]*\))/)) {
      const u = /url\(\s*(['"]?)([^'")]+)\1\s*\)/i.exec(s);
      if (!u) continue;
      const f = (/format\(\s*['"]?([\w-]+)['"]?\s*\)/i.exec(s)?.[1] || '').toLowerCase();
      const guess = f || (/\.(woff2|woff|ttf|otf)(?:[?#]|$)/i.exec(u[2])?.[1] || '').toLowerCase();
      const fmt = { woff2: 'woff2', woff: 'woff', ttf: 'truetype', truetype: 'truetype', otf: 'opentype', opentype: 'opentype' }[guess];
      if (!fmt) continue;
      try { src = new URL(u[2], base).href; } catch { continue; }
      format = fmt;
      break;
    }
    if (!src) continue;
    // the text goes back into CSS: each value keeps only the characters its property can hold
    const keep = (v, re, max) => String(v || '').replace(re, '').trim().slice(0, max);
    const fam = keep(family, /[^A-Za-z0-9 _-]/g, 64);
    if (!fam) continue;
    faces.push({
      family: fam, src, format, subset,
      weight: keep(prop('font-weight'), /[^0-9a-z ]/gi, 16) || '400',
      style: ['normal', 'italic', 'oblique'].includes(prop('font-style').toLowerCase()) ? prop('font-style').toLowerCase() : 'normal',
      display: ['auto', 'block', 'swap', 'fallback', 'optional'].includes(prop('font-display').toLowerCase()) ? prop('font-display').toLowerCase() : 'swap',
      unicodeRange: keep(prop('unicode-range'), /[^Uu+0-9A-Fa-f?, -]/g, 2000),
    });
  }
  const labelled = faces.some((f) => f.subset);
  const kept = labelled ? faces.filter((f) => f.subset === 'latin') : faces;
  return kept.slice(0, MAX_FACES);
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'font';
const EXT = { woff2: 'woff2', woff: 'woff', truetype: 'ttf', opentype: 'otf' };

/** The file name a face is stored under: `<family>-<weight>[-italic].<ext>`. */
const faceFileName = (f) => `${slug(f.family)}-${slug(String(f.weight).replace(/\s+/g, '-'))}${f.style === 'italic' ? '-italic' : ''}.${EXT[f.format] || 'woff2'}`;

/** @font-face text for stored faces: [{ family, weight, style, display, unicodeRange, format, url }]. */
function faceCss(faces) {
  return faces.map((f) => [
    '@font-face {',
    `  font-family: "${f.family.replace(/["\\]/g, '')}";`,
    `  font-style: ${f.style};`,
    `  font-weight: ${f.weight};`,
    `  font-display: ${f.display || 'swap'};`,
    `  src: url("${f.url}") format("${f.format}");`,
    ...(f.unicodeRange ? [`  unicode-range: ${f.unicodeRange};`] : []),
    '}',
  ].join('\n')).join('\n');
}

/** A theme's `fonts` entries (the theme_draft `face` shape) for stored faces, the url a draft "./<path>". */
function themeFonts(faces) {
  return faces.map((f) => ({
    type: 'face', family: f.family, weight: /^\d{3}( \d{3})?$|^normal$|^bold$/.test(String(f.weight)) ? String(f.weight) : '400',
    style: ['normal', 'italic', 'oblique'].includes(f.style) ? f.style : 'normal',
    display: ['auto', 'block', 'swap', 'fallback', 'optional'].includes(f.display) ? f.display : 'swap',
    sources: [{ url: f.url, format: f.format }],
  }));
}

module.exports = { parseFontCss, faceFileName, faceCss, themeFonts, MAX_FACES };
