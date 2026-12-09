import React, { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ThemeContext, getComponentTheme } from "../useTheme";
import { CMSContext } from "../../patterns/page/context";
import { authedFetch } from "../../utils/authedFetch";
import { lookupTheme } from "./lookup.theme";
import { parseLookupConfig, getPath, fillUrl, fillFrom, lookupRouteUrl } from "./lookup.utils";

// Search as you type over an outside catalogue, described as data in the column's `lookup` setting
// (lookup.utils.js; planning/tasks/current/lookup-field-row-reorder-owner-rows.md, part B). Picking a result fills
// every column named in `fill` (and `detail.fill`, from a second call) in one row update: Card hands a column type
// `onChangeRow(patch)`. In a Card's add form with `addOnPick`, the pick adds the record at once (`addItem(patch)`).
// The calls go through dms-server's `/_dms/lookup` (signed-in users, allowlisted hosts only).
export const LookupEdit = ({
    value, onChange, onChangeRow, addItem, isNewItem, name, lookup, placeholder, id, activeStyle,
}) => {
    const { theme: themeFromContext = {} } = useContext(ThemeContext) || {};
    const t = { ...lookupTheme.styles[0], ...getComponentTheme(themeFromContext, "lookup", activeStyle) };
    const { API_HOST, user, app } = useContext(CMSContext) || {};
    const cfg = parseLookupConfig(lookup) || {};
    const minChars = +cfg.minChars || 2;
    const debounceMs = cfg.debounceMs ?? 300;

    const current = value && typeof value === "object" ? (value.value ?? value.originalValue ?? "") : (value ?? "");
    const [text, setText] = useState(String(current));
    const [typed, setTyped] = useState(false); // only a user's typing searches, never the stored value
    const [results, setResults] = useState([]);
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(-1);
    const [status, setStatus] = useState(null); // 'searching' | 'none' | { error }
    const [picking, setPicking] = useState(false);
    const seq = useRef(0);
    const inputRef = useRef(null);
    const menuRef = useRef(null);
    const [menuStyle, setMenuStyle] = useState(null);

    useEffect(() => { if (!typed) setText(String(current)); }, [current, typed]);

    useEffect(() => {
        if (!typed) return;
        const q = text.trim();
        if (!cfg.search?.url || q.length < minChars) { setResults([]); setStatus(null); return; }
        const mine = ++seq.current;
        const timer = setTimeout(async () => {
            setStatus("searching");
            try {
                const res = await authedFetch(lookupRouteUrl(API_HOST, fillUrl(cfg.search.url, { q })), { user, app });
                const json = await res.json();
                if (mine !== seq.current) return;
                if (!res.ok) { setResults([]); setStatus({ error: json?.error || `search failed (${res.status})` }); return; }
                const items = getPath(json, cfg.search.items);
                const list = Array.isArray(items) ? items : (Array.isArray(json) ? json : []);
                setResults(list);
                setActive(list.length ? 0 : -1);
                setStatus(list.length ? null : "none");
                setOpen(true);
            } catch (e) {
                if (mine === seq.current) { setResults([]); setStatus({ error: e?.message || "search failed" }); }
            }
        }, debounceMs);
        return () => clearTimeout(timer);
    }, [text, typed]); // eslint-disable-line react-hooks/exhaustive-deps

    const pick = async (item) => {
        if (!item) return;
        setOpen(false);
        setPicking(true);
        let patch = fillFrom(item, cfg.fill);
        if (cfg.detail?.url) {
            try {
                const res = await authedFetch(lookupRouteUrl(API_HOST, fillUrl(cfg.detail.url, { item })), { user, app });
                if (res.ok) patch = { ...patch, ...fillFrom(await res.json(), cfg.detail.fill) };
            } catch { /* the search fields still fill */ }
        }
        const own = patch[name] ?? getPath(item, cfg.show?.title);
        if (own !== undefined) patch = { ...patch, [name]: own };
        setPicking(false);
        setTyped(false);
        setResults([]);
        if (cfg.addOnPick && isNewItem && addItem) {
            await addItem(patch);
            setText("");
            return;
        }
        setText(own == null ? "" : String(own));
        if (onChangeRow) onChangeRow(patch);
        else onChange?.(own);
    };

    const onKeyDown = (e) => {
        if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive(a => Math.min(results.length - 1, a + 1)); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
        else if (e.key === "Enter" && open && results[active]) { e.preventDefault(); pick(results[active]); }
        else if (e.key === "Escape") { setOpen(false); }
    };

    // The results are a popover: portalled to <body> and placed `fixed` from the input's box, so a Card or
    // section with `overflow-hidden` (or a transformed drawer) can't clip them. Opens below the input, or
    // above it when there's more room there; follows the input on scroll (any scroller) and resize.
    const menuShown = open && results.length > 0;
    const placeMenu = useCallback(() => {
        const box = inputRef.current?.getBoundingClientRect();
        if (!box) return;
        const gap = 4, edge = 8;
        const wanted = menuRef.current?.scrollHeight || 320;
        const below = window.innerHeight - box.bottom - gap - edge;
        const above = box.top - gap - edge;
        const up = below < wanted && above > below;
        setMenuStyle({
            position: "fixed",
            left: box.left,
            width: box.width,
            zIndex: 10000,
            // the room on the chosen side, for the theme's max-height to use (`max-h-[min(20rem,var(--lookup-room))]`)
            "--lookup-room": `${Math.max(120, up ? above : below)}px`,
            ...(up ? { bottom: window.innerHeight - box.top + gap } : { top: box.bottom + gap }),
        });
    }, []);
    useLayoutEffect(() => { if (menuShown) placeMenu(); }, [menuShown, results, placeMenu]);
    useEffect(() => {
        if (!menuShown) return;
        window.addEventListener("scroll", placeMenu, true);
        window.addEventListener("resize", placeMenu);
        return () => {
            window.removeEventListener("scroll", placeMenu, true);
            window.removeEventListener("resize", placeMenu);
        };
    }, [menuShown, placeMenu]);
    // keep the active option in view when the keyboard moves past the list's edge
    useEffect(() => {
        const menu = menuRef.current, row = menu?.children?.[active];
        if (!menuShown || !row) return;
        if (row.offsetTop < menu.scrollTop) menu.scrollTop = row.offsetTop;
        else if (row.offsetTop + row.offsetHeight > menu.scrollTop + menu.clientHeight) menu.scrollTop = row.offsetTop + row.offsetHeight - menu.clientHeight;
    }, [active, menuShown]);

    const listId = `${id || name}-lookup-results`;
    const statusText = picking ? "Adding…"
        : status === "searching" ? "Searching…"
        : status === "none" ? "No results"
        : status?.error ? status.error : null;

    return (
        <div className={t.wrapper}>
            <input
                id={id}
                ref={inputRef}
                className={t.input}
                value={text}
                placeholder={cfg.placeholder || placeholder}
                role="combobox"
                aria-expanded={menuShown}
                aria-controls={listId}
                aria-autocomplete="list"
                autoComplete="off"
                onChange={e => { setTyped(true); setText(e.target.value); }}
                onFocus={() => { if (results.length) setOpen(true); }}
                onBlur={() => setTimeout(() => setOpen(false), 150)}
                onKeyDown={onKeyDown}
            />
            {menuShown && typeof document !== "undefined" ? createPortal(
                <ul id={listId} role="listbox" ref={menuRef} className={t.menu} style={menuStyle || { position: "fixed", visibility: "hidden" }}>
                    {results.map((item, i) => {
                        const title = getPath(item, cfg.show?.title);
                        const subtitle = getPath(item, cfg.show?.subtitle);
                        const image = getPath(item, cfg.show?.image);
                        return (
                            <li key={i} role="option" aria-selected={i === active}
                                className={`${t.option} ${i === active ? t.optionActive : ""}`}
                                onMouseEnter={() => setActive(i)}
                                onMouseDown={e => { e.preventDefault(); pick(item); }}>
                                {image ? <img src={image} alt="" className={t.optionImage} loading="lazy" /> : null}
                                <span className={t.optionText}>
                                    <span className={t.optionTitle}>{title == null ? "" : String(title)}</span>
                                    {subtitle ? <span className={t.optionSubtitle}>{String(subtitle)}</span> : null}
                                </span>
                            </li>
                        );
                    })}
                </ul>,
                document.body,
            ) : null}
            {statusText ? <div className={t.status} aria-live="polite">{statusText}</div> : null}
        </div>
    );
};

export const LookupView = ({ value, className, activeStyle }) => {
    const { theme: themeFromContext = {} } = useContext(ThemeContext) || {};
    const t = { ...lookupTheme.styles[0], ...getComponentTheme(themeFromContext, "lookup", activeStyle) };
    const v = value && typeof value === "object" ? (value.value ?? value.originalValue ?? "") : value;
    return <div className={`${t.view} ${className || ""}`}>{v == null ? "" : String(v)}</div>;
};
