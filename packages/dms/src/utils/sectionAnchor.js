// Section anchors (design_to_live_page_round_2.md, "Contract shared by both halves"): a section may carry
// `anchor`, lowercase letters, digits, `_` and `-`, unique on its page. The page renders it as the `id` of the
// section's outer element, so a link or button to `#<anchor>` scrolls there. A section without one keeps the
// id it always had (its row id), so no existing page changes.
//
// Kept free of imports: the editor, the page view and tests all read it.

export const SECTION_ANCHOR_PATTERN = /^[a-z0-9_-]+$/;

// The id a section's outer element carries.
export const sectionDomId = (section) => section?.anchor || section?.id;

/**
 * Why `anchor` can't be saved on this section, or '' when it can. An empty anchor is always fine (it removes it).
 * `siblings` is the page's sections (the draft list in the editor); `selfId` is this section's row id, so a
 * section keeping its own anchor is no clash.
 */
export function sectionAnchorError(anchor, siblings = [], selfId) {
    const a = String(anchor ?? '').trim();
    if (!a) return '';
    if (!SECTION_ANCHOR_PATTERN.test(a)) {
        return 'Use lowercase letters, digits, - and _ only (no spaces).';
    }
    // A row id is a number: an anchor that is one could take another section's id.
    if (/^\d+$/.test(a)) return 'Add a letter: an anchor of digits only can clash with a section id.';
    const clash = (Array.isArray(siblings) ? siblings : [])
        .find(s => s && String(s.id) !== String(selfId) && s.anchor === a);
    if (clash) {
        const name = typeof clash.title === 'string' && clash.title.trim() ? ` ("${clash.title.trim()}")` : '';
        return `Another section on this page${name} already uses the anchor "${a}". Anchors must be unique on a page.`;
    }
    return '';
}

// How much of the top of the window a fixed or sticky bar (a top nav) covers right now, in px: the lowest bottom
// edge among the fixed / sticky elements found along the window's top line. Anything taller than half the window
// (an open phone menu, a full-screen overlay) is not a bar and is ignored. 0 when nothing covers the top.
export function fixedTopOffset() {
    if (typeof document === 'undefined' || typeof window === 'undefined' || !document.elementsFromPoint) return 0;
    const w = window.innerWidth || 0;
    const h = window.innerHeight || 0;
    const seen = new Set();
    let bottom = 0;
    for (const x of [w * 0.1, w * 0.5, w * 0.9]) {
        for (let el of document.elementsFromPoint(x, 1)) {
            for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
                if (seen.has(el)) break;
                seen.add(el);
                const pos = window.getComputedStyle(el).position;
                if (pos !== 'fixed' && pos !== 'sticky') continue;
                const r = el.getBoundingClientRect();
                if (r.top <= 1 && r.bottom > 0 && r.height < h / 2) bottom = Math.max(bottom, r.bottom);
            }
        }
    }
    return Math.ceil(bottom);
}

// Scroll so the element's top sits just under any fixed / sticky top bar (fixedTopOffset). Used by section buttons
// and by the page's hash handling (render/dmsPageFactory.jsx ScrollToHash), so a nav link and a button to the
// same anchor land in the same place.
export function scrollToElement(el, behavior = 'smooth') {
    if (!el) return;
    el.style.scrollMarginTop = `${fixedTopOffset()}px`;
    el.scrollIntoView({ behavior, block: 'start' });
}

// Scroll to the element `#id` names, if it is on the page. Returns whether it was.
export function scrollToAnchor(hash) {
    if (typeof document === 'undefined') return false;
    const id = String(hash || '').replace(/^#/, '');
    if (!id) return false;
    let el = null;
    try { el = document.getElementById(decodeURIComponent(id)); } catch { el = document.getElementById(id); }
    if (!el) return false;
    scrollToElement(el);
    return true;
}
