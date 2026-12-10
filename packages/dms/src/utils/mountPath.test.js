import { describe, it, expect } from 'vitest';
import { resolveMountPath } from './mountPath';

describe('resolveMountPath', () => {
    const roots = ['/admin', '/auth', '/music'];

    it('prefixes a site-absolute link with a non-root mount', () => {
        expect(resolveMountPath('/my_year_end?year=2026', '/admin', roots)).toBe('/admin/my_year_end?year=2026');
    });

    it('leaves another pattern\'s path alone', () => {
        expect(resolveMountPath('/music/artists', '/admin', roots)).toBe('/music/artists');
    });

    it('is a no-op on a root mount', () => {
        expect(resolveMountPath('/year_end_list?dj=4', '/', roots)).toBe('/year_end_list?dj=4');
    });

    // A root-mounted pattern has no first segment in siteRootPaths, so `~/` is how a link reaches it.
    it('reads ~/ as the site root on any mount', () => {
        expect(resolveMountPath('~/year_end_list?dj=4', '/admin', roots)).toBe('/year_end_list?dj=4');
        expect(resolveMountPath('~/year_end_list', '/', roots)).toBe('/year_end_list');
        expect(resolveMountPath('~/', '/admin', roots)).toBe('/');
    });
});
