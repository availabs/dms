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
