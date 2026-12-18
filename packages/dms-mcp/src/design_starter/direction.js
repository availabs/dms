/**
 * The direction a design system starts from (dms planning/tasks/completed/agent-design-systems-full-method.md, P9): one
 * central idea, three to five signature details that carry it, type and color intent, two or three references, and
 * what the brand is not. design_create takes it and writes DIRECTION.md; design_check reads DIRECTION.md back and
 * looks for each signature detail on a page (data-signature="<slug>"). Guide: the client package's
 * skills/designing-a-dms-design-system.md §0.5.
 *
 * DIRECTION.md:
 *   # Direction: <name>
 *   ## Central idea           one sentence
 *   ## Signature details      3 to 5 list items: - **Name** (`slug`): what it is, where it shows, how the theme carries it
 *   ## Type and color         the intent, not hex values
 *   ## References             2 or 3 list items
 *   ## What it is not         a list or a paragraph
 */

export const DIRECTION_DOC = 'skills/designing-a-dms-design-system.md, §0.5';

export const SECTIONS = [
  { key: 'central_idea', heading: 'Central idea' },
  { key: 'signature_details', heading: 'Signature details' },
  { key: 'type_and_color', heading: 'Type and color' },
  { key: 'references', heading: 'References' },
  { key: 'not', heading: 'What it is not' },
];

const SLUG = /^[a-z][a-z0-9_]{1,39}$/;

/** A detail's name as a marker value: lowercase, underscores. */
export const slugOf = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 's_$1').slice(0, 40);

const norm = (h) => String(h).toLowerCase().replace(/[^a-z]+/g, ' ').trim();
const HEADINGS = new Map([
  ['central idea', 'central_idea'], ['signature details', 'signature_details'], ['type and color', 'type_and_color'],
  ['type and colour', 'type_and_color'], ['type color', 'type_and_color'], ['references', 'references'],
  ['what it is not', 'not'], ['what the brand is not', 'not'], ['not', 'not'],
]);

const items = (text) => String(text || '').split('\n').map((l) => /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(l)?.[1]).filter(Boolean);

/** One signature detail's list item read: { name, slug, text }. Slug: the first `code`, else the bold name. */
function readDetail(line) {
  const code = /`([^`]+)`/.exec(line)?.[1];
  const bold = /\*\*([^*]+)\*\*/.exec(line)?.[1];
  const name = (bold || line.split(/[:—–-]\s/)[0] || line).replace(/`[^`]*`/g, '').replace(/[()*]/g, '').trim();
  return { name, slug: code && SLUG.test(code.trim()) ? code.trim() : slugOf(code || bold || name), text: line.trim() };
}

/**
 * DIRECTION.md read back: { sections: { key: text }, details: [{ name, slug, text }], references: [..], problems: [..] }.
 * problems: what is missing or out of range, each a sentence.
 */
export function readDirection(md) {
  const sections = {};
  let current = null;
  for (const line of String(md || '').split('\n')) {
    const h = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (h) { current = HEADINGS.get(norm(h[1])) || null; if (current) sections[current] = ''; continue; }
    if (/^#\s/.test(line)) { current = null; continue; }
    if (current) sections[current] += `${line}\n`;
  }
  const problems = [];
  for (const s of SECTIONS) if (!String(sections[s.key] || '').trim()) problems.push(`no "## ${s.heading}" section, or it is empty`);
  const details = items(sections.signature_details).map(readDetail);
  if (sections.signature_details != null && (details.length < 3 || details.length > 5)) {
    problems.push(`${details.length} signature details; name three to five, one list item each`);
  }
  const seen = new Set();
  for (const d of details) {
    if (!SLUG.test(d.slug)) problems.push(`the signature detail "${d.name}" has no usable marker name; give it one in backticks, e.g. \`${slugOf(d.name) || 'torn_edge'}\``);
    else if (seen.has(d.slug)) problems.push(`two signature details are both \`${d.slug}\``);
    seen.add(d.slug);
  }
  const references = items(sections.references);
  if (sections.references != null && String(sections.references).trim() && (references.length < 2 || references.length > 3)) {
    problems.push(`${references.length} references; give two or three, one list item each`);
  }
  return { sections, details, references, problems };
}

const asList = (v) => (Array.isArray(v) ? v : String(v || '').split('\n')).map((s) => String(s).replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim()).filter(Boolean);

/**
 * design_create's `direction` (markdown with the five headings, or the fields) as DIRECTION.md. Throws when it is
 * missing or incomplete, saying what to add and where the guide is.
 * @returns {{ md: string, details: { name, slug, text }[] }}
 */
export function directionMarkdown(name, direction) {
  const guide = `Write the direction first and show it to the person (docs_read ${DIRECTION_DOC}), then call design_create with it.`;
  if (direction == null || direction === '' || (typeof direction === 'object' && !Object.keys(direction).length)) {
    throw new Error(`design_create needs a direction: the central idea in one sentence, three to five signature details, type and color intent, two or three references, and what the brand is not. ${guide}`);
  }
  let md;
  if (typeof direction === 'string') {
    md = /^#\s/m.test(direction) ? direction.trim() : `# Direction: ${name}\n\n${direction.trim()}`;
  } else {
    const d = direction;
    const details = (Array.isArray(d.signature_details) ? d.signature_details : []).map((x) => {
      if (typeof x === 'string') return `- ${x.trim()}`;
      const nm = String(x.name || '').trim();
      const slug = x.slug ? String(x.slug).trim() : slugOf(nm);
      const parts = [x.what || x.description, x.where ? `Where: ${x.where}.` : '', x.theme ? `The theme carries it by ${x.theme}.` : ''].filter(Boolean).join(' ');
      return `- **${nm}** (\`${slug}\`): ${parts}`.trim();
    });
    const typeColor = [d.type_and_color, d.type ? `Type: ${d.type}` : '', d.color ? `Color: ${d.color}` : ''].filter(Boolean).join('\n\n');
    md = [
      `# Direction: ${name}`,
      '', '## Central idea', '', String(d.central_idea || '').trim(),
      '', '## Signature details', '', ...details,
      '', '## Type and color', '', String(typeColor).trim(),
      '', '## References', '', ...asList(d.references).map((r) => `- ${r}`),
      '', '## What it is not', '', ...asList(d.not ?? d.what_it_is_not).map((r) => `- ${r}`),
    ].join('\n');
  }
  const read = readDirection(md);
  if (read.problems.length) throw new Error(`The direction isn't complete: ${read.problems.join('; ')}. ${guide}`);
  return { md: `${md.trim()}\n`, details: read.details };
}
