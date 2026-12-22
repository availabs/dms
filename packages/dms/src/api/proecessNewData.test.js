import { describe, expect, test } from 'vitest';
import { processNewData } from './proecessNewData.js';

// A list read whose format names no attributes (the caller asks for columns through filter.attributes)
// used to throw on `format.attributes.reduce`.
describe('processNewData', () => {
  test('a format without attributes still flattens the rows', async () => {
    const cache = { dms: { data: { app1: { byId: {
      7: { id: 7, app: 'app1', type: 't|1:data', "data ->> 'name'": 'Ada' },
    } } } } };
    const rows = await processNewData(cache, 'loadAll', false, 1, 'app1', 't|1:data', {}, { app: 'app1', type: 't|1:data' }, null);
    expect(rows).toEqual([{ id: 7, app: 'app1', type: 't|1:data', name: 'Ada' }]);
  });
});

// A section the reader may not have comes back as 'no-access'. The page must keep the reference it stored:
// a save writes the list back, and a lost id would create a new, empty section in its place.
describe('a page listing a section the reader may not have', () => {
  test('keeps the reference, so a save leaves the section where it was', async () => {
    const format = { app: 'app1', type: 'docs|page', attributes: [{ key: 'sections', type: 'dms-format', isArray: true, format: 'app1+component' }] };
    const ref = { id: '9', ref: 'app1+docs|component' };
    const byId = { 7: { id: 7, app: 'app1', type: 'docs|page', data: { value: { id: 7, title: 'p', sections: [ref] } } } };
    const calls = [];
    const falcor = {
      get: async () => ({ json: { dms: { data: { app1: { byId: { 9: { data: 'no-access', type: 'docs|component' } } } } } } }),
      call: async (...a) => { calls.push(a); return {}; },
      invalidate: async () => {},
    };
    const [page] = await processNewData({ dms: { data: { app1: { byId } } } }, [7], 7, 1, 'app1', 'docs|page', { sections: { ...format.attributes[0], format: 'app1+docs|component' } }, format, falcor);
    expect(page.sections.map(s => s.id)).toEqual(['9']);
    const { updateDMSAttrs } = await import('./updateDMSAttrs.js');
    const out = await updateDMSAttrs({ sections: page.sections }, { sections: { format: 'app1+docs|component' } }, falcor, 7);
    expect(out.sections).toEqual([{ ref: 'app1+docs|component', id: '9' }]);
    expect(calls).toEqual([]);
  });
});
