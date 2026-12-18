import { describe, it, expect, afterEach, vi } from 'vitest';
import { sectionAnchorError, sectionDomId, fixedTopOffset, scrollToElement } from './sectionAnchor';

describe('section anchors', () => {
    const page = [{ id: '71', anchor: 'about', title: 'About' }, { id: '77' }];

    it('the outer id is the anchor, else the row id as before', () => {
        expect(sectionDomId({ id: '71', anchor: 'about' })).toBe('about');
        expect(sectionDomId({ id: '77' })).toBe('77');
    });

    it('takes lowercase letters, digits, _ and -; empty clears', () => {
        expect(sectionAnchorError('get_involved-2', page, '77')).toBe('');
        expect(sectionAnchorError('', page, '77')).toBe('');
        expect(sectionAnchorError('Get Involved', page, '77')).toMatch(/lowercase/);
        expect(sectionAnchorError('42', page, '77')).toMatch(/digits only/);
    });

    it('refuses an anchor another section on the page has, naming it', () => {
        expect(sectionAnchorError('about', page, '77')).toMatch(/Another section on this page \("About"\) already uses the anchor "about"/);
        expect(sectionAnchorError('about', page, '71')).toBe(''); // its own
    });
});

// A minimal stand-in for the browser: elements with a position and a box, stacked along the window's top line.
function fakePage(stack) {
    const body = { parentElement: null };
    const el = (position, top, bottom, parent = body) => ({ position, rect: { top, bottom, height: bottom - top }, parentElement: parent });
    const els = stack.map(([pos, top, bottom]) => el(pos, top, bottom));
    vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 800, getComputedStyle: (e) => ({ position: e.position }) });
    vi.stubGlobal('document', { body, documentElement: {}, elementsFromPoint: () => els });
    els.forEach(e => { e.getBoundingClientRect = () => e.rect; });
}

describe('landing under a fixed or sticky top nav', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('is the bottom of the fixed / sticky bar along the top, else 0', () => {
        fakePage([['fixed', 0, 64.4], ['static', 0, 2000]]);
        expect(fixedTopOffset()).toBe(65);
        fakePage([['sticky', 0, 48]]);
        expect(fixedTopOffset()).toBe(48);
        fakePage([['static', 0, 64]]);
        expect(fixedTopOffset()).toBe(0);
    });

    it('a floating nav card counts to its bottom edge; an open full-height menu does not', () => {
        fakePage([['fixed', -2, 88], ['fixed', 0, 800]]);
        expect(fixedTopOffset()).toBe(88);
    });

    it('a button and a nav link land in the same place: scroll margin is the bar, then scrollIntoView', () => {
        fakePage([['fixed', 0, 70]]);
        const target = { style: {}, scrollIntoView: vi.fn() };
        scrollToElement(target);
        expect(target.style.scrollMarginTop).toBe('70px');
        expect(target.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    });
});
