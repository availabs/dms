import React, { useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ThemeContext, getComponentTheme } from '../useTheme'
import { tooltipTheme } from './Tooltip.theme'

// How far the card sits from its anchor, and from the window's edges.
const GAP = 6;
const EDGE = 8;

// Themed hover card. The CALLER owns the hover (it already tracks it, as a Card cell
// does): pass the anchor's ref and `show`. Drawn in a portal on document.body with fixed
// positioning, so an ancestor's overflow never clips it; above the anchor, or below when
// there is no room. It takes no pointer events, so it can't steal the hover that opened it.
// The look is theme.tooltip[activeStyle] only.
export default function Tooltip ({ anchorRef, show, text, activeStyle }) {
    const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {};
    const t = { ...tooltipTheme.styles[0], ...getComponentTheme(themeFromContext, 'tooltip', activeStyle) };
    const hasText = text !== undefined && text !== null && String(text) !== '';
    const [pos, setPos] = useState(null);

    useLayoutEffect(() => {
        if (!show || !hasText || !anchorRef?.current) { setPos(null); return; }
        const r = anchorRef.current.getBoundingClientRect();
        const x = Math.min(Math.max(r.left + r.width / 2, EDGE), window.innerWidth - EDGE);
        const above = r.top > 56;
        setPos({ x, y: above ? r.top - GAP : r.bottom + GAP, above });
    }, [show, hasText, anchorRef, text]);

    if (!show || !hasText || !pos || typeof document === 'undefined') return null;

    // keep the card inside the window: centred on the anchor unless that crosses an edge
    const shift = pos.x < 160 ? '0' : pos.x > window.innerWidth - 160 ? '-100%' : '-50%';
    return createPortal(
        <div
            role="tooltip"
            className={t.wrapper}
            style={{
                position: 'fixed', left: pos.x, top: pos.y, pointerEvents: 'none',
                transform: `translate(${shift}, ${pos.above ? '-100%' : '0'})`,
            }}
        >
            {String(text)}
        </div>,
        document.body
    );
}
