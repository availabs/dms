import React, {useState, useEffect} from "react";
import { useLocation } from 'react-router';
import { isEqual, cloneDeep, set } from "lodash-es";

import { ThemeContext, getComponentTheme } from "../../../../ui/useTheme";
import { CMSContext, PageContext } from '../../context'

import { SectionEdit, SectionView } from './section'
import CapturedSection from './CapturedSection'
import { IslandsCaptureContext } from '../../../../render/islands/captureContext'
import { elementHidesSection } from './section_utils'
import { sectionDomId } from '../../../../utils/sectionAnchor'
import { sectionArrayTheme } from './sectionArray.theme'
import {useImmer} from "use-immer";
import { getParent } from '../../../../utils/type-utils.js'

// ── Per-section chrome (border / radius / margin) ────────────────────────────
// Compound-card layout model (see
// planning/tasks/current/gap0-section-grid-compound-cards-migration.md): the band
// grid is gap-0 and spacing/borders/corners live on sections.
//   • border: new per-side shape { top,right,bottom,left } composes from the theme's
//     `borderSides` literal-class map; a legacy string key ('full'/'openLeft'/…)
//     still resolves via the theme's `border` preset map (radius baked in) for BC.
//   • radius: per-corner shape { tl,tr,bl,br } composes from `radiusCorners`.
//   • margin: a literal class string (picker-composed) wins; `defaultMargin` is the
//     fallback gutter AND the opt-in switch — themes that don't set it are untouched
//     (they keep their grid gap), so this is fully BC for un-migrated themes.
const resolveBorder = (border, theme) => {
    if (border && typeof border === "object") {
        // When width/color are set the border is drawn via inline style
        // (resolveBorderStyle) — don't ALSO emit the 1px side classes for those
        // sides or the two would stack into a double border. The class path stays
        // the sole source of truth only for the boolean-side case (BC).
        if (border.width != null || border.color != null) return "";
        return ["top", "right", "bottom", "left"]
            .filter(s => border[s]).map(s => theme?.borderSides?.[s] || "").join(" ");
    }
    return theme?.border?.[border || "none"] || "";
};
// Inline-style border, used ONLY when a section sets an explicit `width` (px) and/or
// `color` (hex) — arbitrary runtime widths/colors can't be JIT Tailwind classes, so
// the section-level border is drawn as inline style instead. For each toggled side
// emit border{Side}Width + border{Side}Style:'solid'; a single borderColor applies to
// all sides (width defaults to 1px, color to the theme's #E0EBF0 brand line). Returns
// {} when neither width nor color is set, so boolean-side / legacy-string borders keep
// the class path unchanged (fully backward-compatible).
const resolveBorderStyle = (border) => {
    if (!border || typeof border !== "object") return {};
    if (border.width == null && border.color == null) return {};
    const width = `${border.width || 1}px`;
    const style = { borderColor: border.color || "#E0EBF0" };
    ["Top", "Right", "Bottom", "Left"].forEach(Side => {
        if (border[Side.toLowerCase()]) {
            style[`border${Side}Width`] = width;
            style[`border${Side}Style`] = "solid";
        }
    });
    return style;
};
const resolveRadius = (radius, theme) => {
    if (radius && typeof radius === "object") {
        return ["tl", "tr", "bl", "br"]
            .filter(c => radius[c]).map(c => theme?.radiusCorners?.[c] || "").join(" ");
    }
    return "";
};
// Padding is the section's spacing primitive (NO margins — they fight grid/flex).
// On a gap-0 grid the inter-section gutter is the section wrapper's padding; per-side
// so the shared edge can be zeroed to compose a flush compound card. A literal string
// is used as-is (legacy/BC); a per-side object composes from `theme.paddings`, with
// `theme.sectionPadding` as the all-sides default.
const resolvePadding = (padding, theme) => {
    if (typeof padding === "string") return padding;            // legacy/literal
    const def = theme?.defaultPaddingStep;                      // per-side default step (gutter)
    const map = theme?.paddings || {};
    if (def == null) {                                          // un-migrated theme
        if (padding && typeof padding === "object") {
            return ["top", "right", "bottom", "left"]
                .filter(s => padding[s] != null && padding[s] !== "")
                .map(s => map?.[s]?.[padding[s]] || "").join(" ");
        }
        return theme?.sectionPadding || "";
    }
    // migrated theme: every side defaults to `def`; a per-side object overrides sides
    // (e.g. { bottom: "0" } zeroes the shared edge to fuse with the section below).
    const obj = (padding && typeof padding === "object") ? padding : {};
    return ["top", "right", "bottom", "left"].map(s => {
        const step = (obj[s] != null && obj[s] !== "") ? obj[s] : def;
        return map?.[s]?.[step] || "";
    }).filter(Boolean).join(" ");
};
// Background for the inner card box. A themed key (`theme.backgrounds[bg]`, e.g.
// white / tint / none) or a literal `bg-…` class. (Legacy `border:'full'` already
// bundles `bg-white`, so legacy cards keep their background without setting `bg`.)
const resolveBg = (bg, theme) =>
    theme?.backgrounds?.[bg] || (typeof bg === "string" && bg.startsWith("bg-") ? bg : "");
// Drop shadow for the inner card box. A themed key (`theme.shadows[shadow]`, e.g.
// none/sm/md) or a literal `shadow-…` class. Unset → '' (no shadow), same as every
// other per-section chrome knob — BC for sections that never set this.
const resolveShadow = (shadow, theme) =>
    theme?.shadows?.[shadow] || (typeof shadow === "string" && shadow.startsWith("shadow") ? shadow : "");
// The section's card chrome — rendered on an INNER box (inside the gutter padding) so
// the padding is a true gutter that separates bordered cards (and a shared edge can be
// zeroed to fuse two sections into one card). Content padding inside the card is the
// component's concern (a component-type setting), NOT the section gutter.
// The section's card chrome — rendered on an INNER box (inside the gutter padding).
// Content padding INSIDE the card is the COMPONENT's concern (e.g. the lexical
// component's own default padding), not the section.
//
// CLIPPING: a section whose chrome box is ROUNDED also gets `overflow-hidden`.
// A rounded box that does not clip is broken by definition — square content
// (an image, a full-bleed cell, a coloured row) pokes out through the corner
// arcs, and the section reads as if its content escaped the card. Found on
// WCDB's on-air panel, where the photo's corners sat outside the rail card's
// 18px radius.
//
// Deliberately gated on there BEING a radius rather than applied to every
// section: an un-rounded section has nothing to clip against, and blanket
// clipping would trap content that is meant to escape (a dropdown, a tooltip,
// a negative-margin overlay reaching past its own box). Sections that opt into
// rounded chrome have already declared themselves a card.
const sectionChrome = (v, theme) => {
    const radius = resolveRadius(v?.radius, theme);
    const border = resolveBorder(v?.border, theme);
    // `border` presets bake their own radius in (see resolveBorder), so a
    // section using one is rounded too even with no `radius` key.
    const isRounded = !!radius || /rounded/.test(border);
    return `${border} ${radius} ${resolveBg(v?.bg, theme)} ${resolveShadow(v?.shadow, theme)}${isRounded ? ' overflow-hidden' : ''}`.trim();
};

// Section height. The band is a CSS grid, so a section's cell already stretches
// to its row height; the chrome box inside it is content-height by default,
// which leaves a gap below the shorter of two side-by-side sections. `fill`
// makes both the cell and its chrome box `h-full` so the chrome reaches the
// bottom of the (stretched) cell and side-by-side compound cards compose flush.
// BC: unset/'auto' → '' (no class), so existing sections render byte-identically.
const resolveHeight = (v, theme) => {
    const h = v?.height;
    if (!h || h === 'auto') return '';
    // `fill` also makes the box a flex column so a section component (its child)
    // can `flex-1`/`h-full` up to the section height — see section.jsx fill styles
    // and Card.jsx mainWrapper. Presets/literal heights just set the height.
    return theme?.heights?.[h]?.className ?? (h === 'fill' ? 'h-full flex flex-col' : '');
};

// Defense-in-depth against the shared Y.Array ever holding two stubs with the
// same `id` — found live 2026-08-25 (concurrent-page-editing-data-loss.md
// "Bug 13"): several concurrent-join edge cases around a dev-server restart
// (a server-side one already fixed in ws.js's getOrCreateYDoc, and at least
// one more still not fully root-caused in a real multi-tab reconnect) can
// each independently conclude a room is "empty" and re-seed it from a
// client's own last-known draft_sections, so entries with matching ids end
// up literally duplicated inside the CRDT itself — not just in one client's
// read of it. Rather than keep chasing every possible race window (some are
// inherent to "N clients decide something independently before any of them
// hear from each other" and can't be fully closed without server-side seed
// coordination), this closes the same class of bug at its one true
// choke point: every write this component ever makes to `draft_sections`
// passes through here first. If a duplicate ever does get in — from ANY
// mechanism, present or future — it's stripped before it's ever persisted or
// shown to a user, and the excess entries are deleted from the shared array
// itself (not just filtered locally), so the fix is visible to every other
// client sharing the room, and future joins don't reseed from `stale
// duplicated content either. Keeps first-occurrence order; never touches an
// array with no duplicates (the by-far-common case).
function healRoomDuplicates(room) {
    const arr = room.sectionsArray;
    const current = arr.toArray();
    const seen = new Set();
    const dupIndexes = [];
    current.forEach((entry, i) => {
        const key = String(entry?.id);
        if (seen.has(key)) dupIndexes.push(i);
        else seen.add(key);
    });
    if (dupIndexes.length === 0) return current;
    room.doc.transact(() => {
        for (let i = dupIndexes.length - 1; i >= 0; i--) arr.delete(dupIndexes[i], 1);
    });
    return arr.toArray();
}

// The room once it is ready, or null when it can't be trusted to hold the page's list (no sync, or the server
// refused it or never answered): the save then goes the plain-array way.
async function usableRoom(room) {
    if (!room) return null;
    await room.ready;
    return room.usable() ? room : null;
}

// The room holds bare `{id, ref}` stubs (see save()'s comment for why), but the
// page's own state must not: rendering stubs blanks every section until the
// loader revalidates with resolved content — a visible flash on each save/
// remove/move, and a remount (so a re-fetch) of any section that loads data on
// mount, triggered by a save to a DIFFERENT section. So before handing the
// room's merged order to local state / onChange, put back the content this
// component already has for each id. `overrides` wins (the section just edited
// or created). An id with no local content (a peer's section this tab hasn't
// loaded yet) stays a stub, exactly as before. Content objects carry no
// `_dirty`, so dmsDataEditor re-sends refs only — no extra child writes.
function resolveRoomEntries(stubs, value, overrides = {}) {
    const known = new Map();
    for (const s of Array.isArray(value) ? value : []) {
        if (s && typeof s === 'object' && s.id != null) known.set(String(s.id), s);
    }
    for (const [id, s] of Object.entries(overrides)) known.set(String(id), s);
    return stubs.map((stub) => {
        const content = known.get(String(stub?.id));
        if (!content) return stub;
        const resolved = { ...content, id: stub.id, ref: stub.ref ?? content.ref };
        delete resolved._dirty;
        return resolved;
    });
}

const Edit = ({ value, onChange, attr, group, siteType }) => {
    const {hash} = useLocation();
    const { editPane, format, item  } =  React.useContext(PageContext) || {}
    const { theme:fullTheme = { sectionArray: sectionArrayTheme}, UI } = React.useContext(ThemeContext) || {}
    // `group.theme` selects this band's `pages.sectionArray` style as well as its
    // layoutGroup style — the same convention sectionGroup.jsx already uses for
    // `pages.sectionGroup`. An unmatched/undefined name resolves to styles[0]
    // (getComponentTheme falls back and inherits missing keys), so this is a
    // strict no-op for every band that doesn't opt into a named style. It exists
    // so a brand can give ONE band a different section grid — e.g. an admin band
    // that fills its column while the public bands keep the centered measure.
    const theme = getComponentTheme(fullTheme, 'pages.sectionArray', group?.theme)
    const [ values, setValues ] = useImmer(value);
    const [edit, setEdit] = React.useState({
        index: -1,
        value: '',
        type: 'new'
    })
    const [ active, setActive ] = useState(); // to handle multiple spreadsheet components on a page in conjunction with arrow/selection/copy controls

    const { Icon } = UI;

    // Shared Y.Array room for this page's section list (see
    // sync/page-structure-provider.js for why: concurrent add/delete/reorder
    // used to compute a new array from whatever `value` this component last
    // rendered with, so two clients editing the same page at once could
    // silently drop each other's changes — see "Bug 1" in
    // planning/tasks/current/concurrent-page-editing-data-loss.md). Only
    // joined when sync is actually active — a page with multiple section
    // groups mounts one of these per group, all sharing the same room via
    // the provider's own ref-counting. `null` when sync is off, which is the
    // signal save/remove/moveItem below use to fall back to the original
    // plain-array behavior unchanged.
    //
    // The provider (and yjs with it) is imported on demand: only a sync-enabled
    // client ever joins, and by the time `__dmsSyncAPI` exists that client has
    // already loaded yjs and the sync manager (sync/index.js imports both), so
    // this is one small fetch. Until it resolves, `roomRef` stays null — the
    // same plain-array fallback as sync-off.
    // See planning/tasks/completed/bundle-split-initial-graph.md.
    const roomRef = React.useRef(null);
    React.useEffect(() => {
        if (!item?.id || !globalThis.__dmsSyncAPI) return;
        let room = null;
        let cancelled = false;
        import('../../../../sync/page-structure-provider.js').then(({ joinPageStructureRoom }) => {
            if (cancelled) return;
            room = joinPageStructureRoom(item.id, value);
            roomRef.current = room;
        });
        return () => {
            cancelled = true;
            room?.disconnect();
            roomRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- join once per page, not on every `value` change
    }, [item?.id]);

    React.useEffect(() => {
        // if page changes while a section is being edited, reset.
        if(edit?.index >= 0) {
            setEdit({
                index: -1,
                value: '',
                type: 'new'
            })
        }
    }, [item?.id])

    React.useEffect(() => {
        //------------------------------------------
        // update value edit clone on receiving data
        // -----------------------------------------
        if (!value || !value.map) {
            setValues([''])
        }else if(!isEqual(value, values)) {
            setValues(value)
        }
    }, [value]);

    React.useEffect(() => {
        const id = setTimeout(() => {
            if(!isEqual(values, value)) {
                onChange(values);
            }
        }, 300);
        return () => clearTimeout(id);
    }, [values]);



    const setEditValue = (v) => setEdit({...edit, value: v})
    const setEditIndex = (i) => setEdit({...edit, index: i})

    const cancel = () => {
       setEdit({index: -1, value:'',type:'new'})
    }

    const saveIndex = (i, v) => {
        setValues(draft => {
            draft[i] = typeof v === 'object' && v ? { ...v, _dirty: true } : v;
        })
    }

    const save = async () => {
        const trackingId = crypto.randomUUID();
        let action = ''
        const room = await usableRoom(roomRef.current);

        // --- sync active: apply as a real Y.Array op, merges losslessly with
        // any concurrent peer op instead of overwriting them. See
        // sync/page-structure-provider.js.
        //
        // Important: the shared array holds ONLY resolved {id, ref} stubs —
        // same shape as every other entry already in draft_sections — never
        // raw unresolved content. An earlier version of this fix put the
        // id-less "new section" placeholder straight into the shared array;
        // once relayed to peers, EACH peer's own onChange (which sends the
        // full merged array through the existing apiUpdate/dmsAttrsData
        // "no id → create a row" path) would independently try to create a
        // row for that same still-id-less placeholder — one section typed
        // by one user came out as up to N duplicate rows across N
        // concurrently-open clients. Resolving to a real id ourselves first
        // (sync.localCreate/localUpdate, same calls dmsAttrsData would have
        // made) and only ever sharing the resolved reference avoids that
        // category of bug entirely — every entry in the array is always
        // safe for any peer to read and re-send.
        if (room) {
            // See page-structure-provider.js's `reseedIfEmpty` doc comment: the
            // mount-time seed can have locked in a stale/empty snapshot if
            // sync's bootstrap/catch-up was still in flight at mount — this is
            // this client's last chance to correct that with the CURRENT
            // `value` (a plain closure over the latest render, not mount-time)
            // before its own op silently clobbers content it never actually saw.
            room.reseedIfEmpty(value);
            const arr = room.sectionsArray;
            // A page's own type is "{patternInstance}|page" — its sibling
            // component type is "{patternInstance}|component", i.e. the same
            // PARENT segment (per utils/type-utils.js's {parent}|{kind}
            // scheme), not the page's own instance (pages have no instance
            // name — getInstance("pages|page") is null, not "pages").
            const componentType = `${getParent(item.type)}|component`;
            const syncAPI = globalThis.__dmsSyncAPI;
            // Content for the section this save touched, for resolveRoomEntries.
            const overrides = {};
            if (edit.type === 'update') {
                const targetId = edit.value?.id;
                const stripped = { ...edit.value };
                for (const k of ['id', 'ref', 'created_at', 'updated_at', 'created_by', 'updated_by']) delete stripped[k];
                if (targetId != null) {
                    await syncAPI.localUpdate(targetId, stripped);
                    overrides[targetId] = edit.value;
                }
                action = `edited section ${edit?.value?.title ? `${edit?.value?.title} ${edit.index+1}` : edit.index+1}`
                // Membership doesn't change on an update — nothing to insert/delete
                // in the array, just re-send the current (unchanged) membership so
                // this client's `has_changes`/history bookkeeping still fires below.
            } else {
                const newSectionData = {
                    ...(edit.value || {}),
                    trackingId,
                    group: group?.name,
                    is_draft: true
                };
                const newId = await syncAPI.localCreate(item.app, componentType, newSectionData);
                overrides[newId] = { ...newSectionData, id: newId, ref: `${item.app}+${componentType}` };
                room.doc.transact(() => {
                    const insertAt = Math.min(Math.max(edit.index, 0), arr.length);
                    arr.insert(insertAt, [{ id: newId, ref: `${item.app}+${componentType}` }]);
                });
                action = `added section ${edit?.value?.title ? `${edit?.value?.title} ${edit.index+1}` : edit.index+1}`
            }
            // Give any near-simultaneous peer op a chance to relay in before
            // reading back and sending — see page-structure-provider.js's
            // waitForQuiet for why this is load-bearing, not cosmetic.
            await room.settle();
            const merged = resolveRoomEntries(healRoomDuplicates(room), value, overrides);
            cancel()
            setValues([...merged, ''])
            onChange(merged, action)
            return;
        }

        // --- sync inactive: original plain-array behavior, unchanged ---
        let cloneValue = cloneDeep(value || [])
        if(edit.type === 'update') {
            cloneValue[edit.index] = { ...edit.value, _dirty: true }

            action = `edited section ${edit?.value?.title ? `${edit?.value?.title} ${edit.index+1}` : edit.index+1}`
        } else {
            cloneValue.splice(edit.index, 0, {
                ...(edit.value || {}),
                trackingId,
                group: group?.name,
                is_draft: true
            })
            action = `added section ${edit?.value?.title ? `${edit?.value?.title} ${edit.index+1}` : edit.index+1}`
        }
        //console.log('edit on save', edit)

        cancel()
        setValues([...cloneValue, ''])
        /* await */ onChange(cloneValue,action)

    }

    const remove = async (i) => {
        const action = `removed section ${edit?.value?.title ? `${edit?.value?.title} ${edit.index+1}` : edit.index+1}`
        const room = await usableRoom(roomRef.current);

        if (room) {
            room.reseedIfEmpty(value); // see save()'s identical comment above
            const arr = room.sectionsArray;
            const targetId = edit.type === 'update' ? edit.value?.id : value?.[i]?.id;
            const idx = targetId != null
                ? arr.toArray().findIndex(r => String(r?.id) === String(targetId))
                : (edit.type === 'update' ? edit.index : i);
            room.doc.transact(() => {
                if (idx >= 0 && idx < arr.length) arr.delete(idx, 1);
            });
            await room.settle();
            const merged = resolveRoomEntries(healRoomDuplicates(room), value);
            cancel()
            onChange(merged, action)
            return;
        }

        let cloneValue = cloneDeep(value)

        if(edit.type === 'update') {
            cloneValue.splice(edit.index, 1)
        } else {
           cloneValue.splice(i, 1)
        }
        //console.log('remove', value, cloneValue)
        // console.log('edit on remove', edit)
        cancel()
        onChange(cloneValue, action)
    }

    const update = (i) => {
        setEdit({index: i, value:value[i],type:'update'})
    }

    async function moveItem(from, dir) {
        const room = await usableRoom(roomRef.current);
        let to = from + dir

        // Known limitation (documented in the fix design in
        // planning/tasks/current/concurrent-page-editing-data-loss.md):
        // Y.Array has no native "move" primitive — this is delete+insert,
        // same as the non-CRDT path below, just applied as one Yjs
        // transaction. Safe for a single mover; two clients concurrently
        // reordering overlapping items can still surprise (a well-known hard
        // case for array CRDTs generally, not specific to this codebase).
        if (room) {
            room.reseedIfEmpty(value); // see save()'s identical comment above
            const arr = room.sectionsArray;
            if(to < 0 || to >= arr.length){
                return
            }
            room.doc.transact(() => {
                const moved = arr.get(from);
                arr.delete(from, 1);
                arr.insert(to, [moved]);
            });
            await room.settle();
            onChange(resolveRoomEntries(healRoomDuplicates(room), value))
            return;
        }

        let cloneValue = cloneDeep(value)
        // remove `from` item and store it

        if(to < 0 || to >= cloneValue.length){
            return
        }
        var f = cloneValue.splice(from, 1)[0];
        // insert stored item into position `to`
        cloneValue.splice(to, 0, f);
        onChange(cloneValue)
    }

    const hideDebug = true
    //console.log('test 123', values, group)

    let valuesToRender =  [...values,{}];
    if(edit.type === 'new') {
        valuesToRender.splice(edit.index, 0, {});
    }

    return (
        <div className={theme?.wrapper}>
        { editPane?.showGrid && (
            <div className={theme?.gridOverlay}>
                <div className={`
                        ${theme?.container}
                        ${theme?.gridviewGrid}
                        ${theme?.layouts[group?.full_width === 'show' ? 'fullwidth' : 'centered']}
                    `}
                >
                    {[...Array(theme?.gridSize).keys()].map(d => <div key={d} className={theme?.gridviewItem}  />)}
                </div>
            </div>
        )}
            <div className={`
                ${theme?.container}
                ${theme?.layouts?.[group?.full_width === 'show' ? 'fullwidth' : 'centered']}
            `}>

                {valuesToRender
                    //.filter(v => v.group === group.name || !v.group && group?.name === 'default')
                    .map((v,i) => {
                    // only render sections in this group
                    // but must render fragments for all to maintain indexes.
                    if(!(v.group === group.name || (!v.group && group?.name === 'default')) && i !== edit.index) {
                        //console.log('fragment',group.name, v.group)
                        return <React.Fragment key={i}></React.Fragment>
                    }

                    // Theme can declare what "no explicit size" means for new
                    // sections via `theme.defaultSize`. The legacy 6-col grid
                    // used "1" (= full width); a 12-col grid wants "12".
                    // Falls back to "1" so existing themes are unaffected.
                    const defaultSize = theme?.defaultSize || "1";
                    const size = (edit.index === i ? edit?.value?.size : v?.size) || defaultSize;
                    const rowspan = (edit.index === i ? edit?.value?.rowspan : v?.rowspan) || "1";
                    const isSticky = (edit.index === i ? edit?.value?.sticky : v?.sticky) || false;
                    const stickyTop = (edit.index === i ? edit?.value?.stickyTop : v?.stickyTop ) || 0;
                    const colspanClass = (theme?.sizes?.[size] || theme?.sizes?.[defaultSize])?.className;
                    const rowspanClass = (theme?.rowspans?.[rowspan] || theme?.rowspans?.["1"])?.className
                    // Inline border style — non-empty only when the section set width/color.
                    const cardBorderStyle = resolveBorderStyle(v?.border);

                    // console.log('section', v, v.error)
                    return (
                        <div
                            key={i}
                            // the section's `anchor` when it has one (utils/sectionAnchor.js), else its row id as before;
                            // an anchored section keeps its row id in data-dms-section so `#<row id>` links still land
                            id={sectionDomId(v)}
                            data-dms-section={v?.anchor ? v?.id : undefined}
                            className={`
                                ${resolvePadding(v?.padding, theme)}
                                ${theme?.sectionEditWrapper}
                                ${colspanClass} ${rowspanClass}
                                ${resolveHeight(v, theme)}
                            `}
                            style={{paddingTop: v?.offset }}
                            onClick={() => {
                                if(active === v.id) return;

                                if (v?.element?.['element-type'] === 'Spreadsheet' && active !== v?.id) {
                                    setActive(v.id);
                                }else if(v.id){
                                    setActive(undefined)
                                }
                            }}
                        >
                            <div data-dms-edit-chrome="" className={edit.index === i ? theme?.sectionEditing : hash === `#${v.id}` ? theme?.sectionHighlight : theme?.sectionEditHover} />
                            {/* add to top */}
                            {
                                edit?.index === -1 && <div data-dms-edit-chrome=""
                                    className={theme?.addSectionButton}>
                                    <div className={theme?.spacer} />
                                    <div className={theme?.addSectionIconWrapper} onClick={() => setEditIndex(Math.max(i, 0))}>
                                        <div><Icon icon='Plus' className={theme?.addSectionIcon}/></div>
                                        <div className={theme?.addSectionTextWrapper}><div className={theme?.addSectionText}>Add</div></div>
                                    </div>
                                    <div className={theme?.spacer} />
                                </div>
                             }

                            {/* Inner card box — carries the section's chrome (border /
                                radius / bg) inside the gutter padding, so the gutter
                                separates bordered cards and a zeroed shared edge fuses
                                two sections into one card. */}
                            <div
                                className={`${sectionChrome(v, theme)} ${resolveHeight(v, theme)}`.trim()}
                                style={
                                    (rowspan > 1 && isSticky)
                                        ? { ...cardBorderStyle, position: 'sticky', top: stickyTop }
                                        : (Object.keys(cardBorderStyle).length ? cardBorderStyle : undefined)
                                }
                            >
                            {/* edit new or existing section */}
                            {edit.index === i
                                ? <SectionEdit
                                    // key={v.id} having key introduces bugs while adding a new section
                                    i={i}
                                    group={group}
                                    value={edit.value}
                                    attributes={attr?.attributes}
                                    siteType={siteType}
                                    format={format}
                                    onChange={setEditValue}
                                    onSave={save}
                                    onCancel={cancel}
                                    onRemove={remove}
                                    moveItem={moveItem}
                                />
                                : ''
                            }

                            {/* show section if not being edited */}
                            { v !== '' && !(edit.index === i && edit.type === 'update') ?
                                <SectionView
                                    key={v.id} // to prevent value glitch while removing sections
                                    i={i}
                                    group={group}
                                    value={v}
                                    attributes={attr?.attributes}
                                    siteType={siteType}
                                    format={format}
                                    isActive={v?.element?.['element-type'] === 'Spreadsheet' ? active === v?.id : undefined}
                                    editPageMode={true}
                                    moveItem={moveItem}
                                    onRemove={remove}
                                    onChange={ saveIndex }
                                    // addAbove={() => setEditIndex(i)}
                                    onEdit={ edit.index === -1 ? (e) => update(i)  : null }
                                /> : v?.status?.length > 1 ? <div>Error</div> : ''}
                            </div>

                            {/* add new section at end  */}

                        </div>
                    )
                })
            }
            {
                edit?.index === -1 ? <AddSectionButton onClick={() => setEditIndex(Math.max(values.length, 0))}/> : ''
            }

            </div>
        </div>
    )
}

// `collapsed`: the band is a collapsed `collapsible` group (sectionGroup.jsx); only its
// `showWhenCollapsed` sections show. The others stay mounted under the `hidden` attribute,
// so their data loads with the page and opening the band is instant.
const View = ({value, attr, group, siteType, collapsed = false}) => {
    if (!value || !value.map) { return '' }
    const {hash} = useLocation();
    const { format  } =  React.useContext(PageContext) || {}
    const [active, setActive] = useState();
    // Islands path's server pass: each section gets its own capture (CapturedSection.jsx)
    const islandsCapture = React.useContext(IslandsCaptureContext);
    const { theme:fullTheme = {sectionArray: sectionArrayTheme} } = React.useContext(ThemeContext);
    // `group.theme` selects this band's `pages.sectionArray` style as well as its
    // layoutGroup style — the same convention sectionGroup.jsx already uses for
    // `pages.sectionGroup`. An unmatched/undefined name resolves to styles[0]
    // (getComponentTheme falls back and inherits missing keys), so this is a
    // strict no-op for every band that doesn't opt into a named style. It exists
    // so a brand can give ONE band a different section grid — e.g. an admin band
    // that fills its column while the public bands keep the centered measure.
    const theme = getComponentTheme(fullTheme,'pages.sectionArray', group?.theme)

    const hideSectionCondition = section => !elementHidesSection(section?.element) && !section?.hideInView;

    return (
        <div
            className={`
                ${theme?.container}
                ${theme?.layouts?.[group?.full_width === 'show' ? 'fullwidth' : 'centered']}
            `}
        >
            {
                value.filter(v => hideSectionCondition(v))
                    .filter(v => v.group === group.name || (!v.group && group?.name === 'default'))
                    //.sort((a,b) => a.order - b.order)
                    .map((v, i) => {
                        const defaultSize = theme?.defaultSize || "1";
                        const size = v?.size || defaultSize;
                        const rowspan = v?.rowspan || "1";
                        const isSticky = v?.sticky || false;
                        const colspanClass = (theme?.sizes?.[size] || theme?.sizes?.[defaultSize])?.className;
                        const rowspanClass = (theme?.rowspans?.[rowspan] || theme?.rowspans?.["1"])?.className;
                        // Inline border style — non-empty only when the section set width/color.
                        const cardBorderStyle = resolveBorderStyle(v?.border);

                        return (
                            <div id={sectionDomId(v)} data-dms-section={v?.anchor ? v?.id : undefined}
                                key={i} hidden={collapsed && !v?.showWhenCollapsed}
                                className={`
                                    ${v?.is_header ? '' : resolvePadding(v?.padding, theme)}
                                    ${theme?.sectionViewWrapper}
                                    ${colspanClass} ${rowspanClass}
                                    ${resolveHeight(v, theme)}
                                `}
                                style={{ paddingTop: v?.offset }}
                                 onClick={() => {
                                     if(active === v.id) return;
                                     if (v?.element?.['element-type'] === 'Spreadsheet' && active !== v?.id) {
                                         setActive(v.id);
                                     }else if(v.id){
                                         setActive(undefined)
                                     }
                                 }}
                            >
                                {/* #hash target — an overlay, as in edit mode (was a class on
                                    this wrapper, which fought its own `relative`). */}
                                {hash === `#${v.id}` ? <div className={theme?.sectionHighlight} /> : null}
                                {/* Inner card box — section chrome (border/radius/bg)
                                    inside the gutter padding. */}
                                <div
                                    className={`${sectionChrome(v, theme)} ${resolveHeight(v, theme)}`.trim()}
                                    style={
                                        (rowspan > 1 && isSticky)
                                            ? { ...cardBorderStyle, position: 'sticky', top: v?.stickyTop || 0 }
                                            : (Object.keys(cardBorderStyle).length ? cardBorderStyle : undefined)
                                    }
                                >
                                {(() => {
                                    const sectionView = (
                                        <SectionView
                                            key={v?.id || i}
                                            i={i}
                                            group={group}
                                            value={v}
                                            attributes={attr?.attributes}
                                            siteType={siteType}
                                            format={format}
                                            isActive={v?.element?.['element-type'] === 'Spreadsheet' ? active === v?.id : undefined}
                                        />
                                    );
                                    return islandsCapture?.sections
                                        ? <CapturedSection capture={islandsCapture} index={value.indexOf(v)} section={v}>{sectionView}</CapturedSection>
                                        : sectionView;
                                })()}
                                </div>
                            </div>
                        )
                    })
            }
        </div>
    )
}



export default {
    "EditComp": Edit,
    "ViewComp": View
}


const AddSectionButton = ({onClick}) => {
    const { theme:fullTheme = {}, UI} = React.useContext(ThemeContext);
    const theme = getComponentTheme(fullTheme, 'pages.sectionArray')
    const {Icon} = UI;
    return (
        <div data-dms-edit-chrome=""
            className={`
                ${theme?.addSectionEndWrapper || 'p-[1px]'}
                ${theme?.sectionEditWrapper}
                ${theme?.sizes?.[theme?.defaultSize || "1"]?.className}
                ${theme?.rowspans?.["1"]?.className}
            `}
        >
            <div className={theme?.sectionEditHover} />
                <div
                    onClick={onClick}
                    className={theme?.addSectionEndButton || theme?.addSectionButton}>
                    <div className={theme?.spacer} />
                    <div className={theme?.addSectionIconWrapper}>
                        <div><Icon icon='Plus' className={theme?.addSectionIcon}/></div>
                        <div className={theme?.addSectionTextWrapper}><div className={theme?.addSectionText}>Add</div></div>
                    </div>
                    <div className={theme?.spacer} />
                </div>
        </div>
    )
}
