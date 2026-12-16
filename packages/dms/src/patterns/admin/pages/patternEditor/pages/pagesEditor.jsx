import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { cloneDeep, get } from 'lodash-es';
import { ThemeContext, getComponentTheme } from '../../../../../ui/useTheme';
import { getInstance } from '../../../../../utils/type-utils';
import Table from '../../../../../ui/components/table';
import { tableTheme } from '../../../../../ui/components/table/table.theme';
import { pagesEditorTheme } from './pagesEditor.theme';
import { enrichSection, loadPageHistory, loadSectionsByRefs } from './pagesEditor.utils';
import { AdminContext } from '../../../context';
import { appendHistoryEntry } from '../../../../utils';
import { descendantsOf } from '../../../../../utils/descendants';
import { resolveSubdomainAuthPermissions } from '../../../../../dms-manager/auth/permissions';
import { can } from '../../../../../dms-manager/auth/can';
import { getPatternType } from '../../../../registry';

// ─── helpers ──────────────────────────────────────────────────────────────────

function slugify(s) {
    return (s || 'untitled').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function slugOf(page, byId) {
    if (page.url_slug) return page.url_slug;
    if (!page.title) return '(no data)';
    const parts = [];
    let cur = page;
    while (cur) {
        parts.unshift(slugify(cur.title));
        cur = cur.parent != null ? byId[String(cur.parent)] : null;
    }
    return '/' + parts.join('/');
}

function childrenOf(page, byId, pages) {
    return pages.filter(p => String(p.parent) === String(page.id)).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
}

function descendants(page, byId, pages) {
    return childrenOf(page, byId, pages).flatMap(c => [c, ...descendants(c, byId, pages)]);
}

function needsPublish(page) {
    return page.published === 'draft' || !!page.has_changes;
}

function isOrphan(page, byId) {
    return page.parent != null && page.parent !== '' && !byId[String(page.parent)];
}

// Resolves a section ref (id, JSON string, or object) to the full component from compById
function resolveCompRef(ref, compById) {
    if (ref == null) return null;
    let id = ref;
    if (typeof ref === 'string' && ref.startsWith('{')) {
        try { id = JSON.parse(ref).id; } catch (_) {}
    } else if (typeof ref === 'object') {
        id = ref.id;
    }
    return compById[String(id)] || null;
}

// Strips identity fields from a component so updateDMSAttrs creates new rows
function stripCompIdentity(comp) {
    const s = cloneDeep(comp);
    delete s.id; delete s.ref; delete s.is_draft;
    delete s.created_at; delete s.updated_at;
    delete s.created_by; delete s.updated_by;
    return s;
}

// Re-fetches a single page row straight from the server, bypassing the Falcor cache and
// whatever `pages`/`compById` React state currently holds. publishPage/discardPage/
// duplicatePage must call this (and fetchFreshCompById below) immediately before reading
// a page's sections — the pattern table stays mounted for a long admin session, so an
// out-of-band write (another tab, the single-page editor, the CLI) landing between mount
// and the click could otherwise be cloned/overwritten off a stale in-memory snapshot.
// Hardening prompted by the 2026-09-11 mitigat-ny-prod/county_template "Home" page
// incident — see Bug 18's "Static root-cause narrowing" / "Owner correction" notes in
// src/dms/planning/tasks/current/concurrent-page-editing-data-loss.md (that incident's own
// first write was likely a legitimate Discard on already-fresh data, not this race — but the
// race is real and worth closing regardless). Mirrors the CLI's own `page publish` command
// (cli/src/commands/page.js), which re-fetches for the same reason.
async function fetchFreshPage(falcor, app, pageId) {
    await falcor.invalidate(['dms', 'data', app, 'byId', pageId]);
    const res = await falcor.get(['dms', 'data', app, 'byId', pageId, ['data']]);
    const data = get(res, ['json', 'dms', 'data', app, 'byId', String(pageId), 'data'], null);
    return data ? { id: pageId, ...data } : null;
}

// Same freshness guarantee as fetchFreshPage, for the section rows a page's refs point at.
async function fetchFreshCompById(falcor, app, refs) {
    if (!refs?.length) return {};
    const ids = refs
        .map(ref => (ref == null ? null : (typeof ref === 'object' ? ref.id : ref)))
        .filter(id => id != null)
        .map(String);
    await Promise.all(ids.map(id => falcor.invalidate(['dms', 'data', app, 'byId', id])));
    return loadSectionsByRefs(refs, app, falcor);
}

function computeUrlSlug(title, existingPages, index, parent) {
    const parentPage = parent != null && parent !== ''
        ? existingPages.find(p => String(p.id) === String(parent))
        : null;
    const parentSlug = parentPage?.url_slug ? `${parentPage.url_slug}/` : '';
    const base = `${parentSlug}${slugify(title)}`;
    const taken = new Set(existingPages.map(p => p.url_slug).filter(Boolean));
    if (!taken.has(base)) return base;
    return `${base}_${index}`;
}

// ─── section enrichment ───────────────────────────────────────────────────────
// enrichSection is imported from pagesEditor.utils.js

function sectionMatch(s, { typeFilter = '', srcFilter = '', search = '' } = {}) {
    if (typeFilter) {
        const et = s.element?.['element-type'] || '';
        if (et !== typeFilter) return false;
    }
    if (srcFilter === '__any__') {
        if (!s._sourceName) return false;
    } else if (srcFilter) {
        if (s._sourceName !== srcFilter) return false;
    }
    if (search) {
        const q = search.toLowerCase();
        const title = (s.title || '').toLowerCase();
        const src = (s._sourceName || '').toLowerCase();
        const sum = (s._summary?.text || '').toLowerCase();
        if (!title.includes(q) && !src.includes(q) && !sum.includes(q)) return false;
    }
    return true;
}

function formatUpdatedAt(isoString) {
    if (!isoString) return null;
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return null;
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// ─── sections panel ───────────────────────────────────────────────────────────

const TYPE_BADGE_CLASS = {
    Card: 'badgeCard',
    Spreadsheet: 'badgeSpreadsheet',
    Lexical: 'badgeLexical',
    Map: 'badgeMap',
    Header: 'badgeHeader',
    Footer: 'badgeFooter',
    Graph: 'badgeGraph',
};

function SectionLabel({ section, t }) {
    const title = section.title;

    if (title && title !== '(untitled)' && title !== 'Untitled Section') {
        return <span className={t.sectionTitle}>{title}</span>;
    }

    const elementType = section.element?.['element-type'] || '';
    const isLexical = elementType === 'lexical' || elementType === 'Lexical' || elementType === 'Rich Text';

    if (isLexical) {
        const summary = section._summary;
        if (!summary || summary.kind === 'empty') {
            return <span className={t.sectionEmpty}>(empty section)</span>;
        }
        const firstLine = summary.text?.split('\n\n')[0] || summary.text;
        return <span className={t.sectionDerived}>¶ {firstLine}</span>;
    }

    return <span className={t.sectionEmpty}>(untitled)</span>;
}

function renderSectionRow(s, i, { viewUrl, setPreviewSection, isPublished, t, UI }) {
    const elementType = s.element?.['element-type'] || s['element-type'] || '';
    const typeKey = TYPE_BADGE_CLASS[elementType] || 'badgeLexical';
    const levelNum = s.level != null ? +s.level : null;
    return (
        <div
            key={i}
            className={t.sectionRow}
            style={{ gridTemplateColumns: t.sectionRowCols || '1fr 90px 200px 80px 60px 60px' }}
        >
            <span className="min-w-0 overflow-hidden flex items-center">
                <SectionLabel section={s} t={t} />
                {isPublished
                    ? <span className={t.sectionBadgePublished}>pub</span>
                    : <span className={t.sectionBadgeDraft}>draft</span>
                }
            </span>
            <span>
                <span className={`${t.badgeBase} ${t[typeKey]}`}>
                    {elementType || 'Lexical'}
                </span>
            </span>
            <span className="truncate">
                {s._sourceName
                    ? <span className={t.srcLabel}>{s._sourceName}</span>
                    : <span className="text-[var(--t-pencil)] text-xs">—</span>}
            </span>
            <span>
                {s._viewChip
                    ? <span className={s._viewChip.stale ? t.viewChipStale : s._viewChip.fresh ? t.viewChipFresh : t.viewChipOk}>
                        v{s._viewChip.view}{s._viewChip.fresh ? ' ✓' : ''}
                      </span>
                    : <span className="text-[var(--t-pencil)] text-xs">—</span>}
            </span>
            <span>
                {levelNum != null
                    ? <span className={`${t.levelPill} ${levelNum === 0 ? t.levelHidden : t.levelHeading}`}>
                        {levelNum === 0 ? 'hidden' : `H${levelNum}`}
                      </span>
                    : <span className="text-[var(--t-pencil)] text-xs">—</span>}
            </span>
            <span className="flex justify-end">
                <UI.Button
                    activeStyle="small"
                    onClick={setPreviewSection ? () => setPreviewSection({ ...s, _pageViewUrl: viewUrl }) : undefined}
                >
                    Preview
                </UI.Button>
            </span>
        </div>
    );
}

function SectionsPanel({ page = {}, baseUrl = '', navigate, setPreviewSection, apiUpdate, app, patternInstance, onRefresh, compById, t }) {
    const { UI } = useContext(ThemeContext) || {};
    // 'draft' | 'published'. Default to published (the settled state); fall back to
    // draft only for pages that have never been published yet.
    const [mode, setMode] = useState(() => (
        (page.section_groups?.length > 0 || page.sections?.length > 0) ? 'published' : 'draft'
    ));
    const [processingGroup, setProcessingGroup] = useState(null);
    const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(null); // { groupName, sections }

    const hasMeaningfulTitle = s => s.title && s.title !== 'Untitled Section' && s.title !== '(untitled)';

    const pageSlug = page.url_slug || '';
    const editUrl = baseUrl && pageSlug ? `${baseUrl}/edit/${pageSlug}` : null;
    const viewUrl = baseUrl && pageSlug ? `${baseUrl}/${pageSlug}` : null;

    // Mode-specific section list.
    // 'draft'     → resolve page.draft_sections through compById
    // 'published' → resolve page.sections through compById
    const sectionsForMode = useMemo(() => {
        const refs = mode === 'draft' ? (page.draft_sections || []) : (page.sections || []);
        return refs
            .map(ref => resolveCompRef(ref, compById))
            .filter(Boolean)
            .map(enrichSection);
    }, [mode, page.draft_sections, page.sections, compById]);

    // Mode-specific group list: section_groups when published, draft_section_groups when draft.
    const groupsForMode = useMemo(
        () => mode === 'published' ? (page.section_groups || []) : (page.draft_section_groups || []),
        [mode, page.section_groups, page.draft_section_groups]
    );

    const groupNamesForMode = useMemo(
        () => new Set(groupsForMode.map(g => g.name).filter(Boolean)),
        [groupsForMode]
    );

    // groupsForMode/sectionsForMode are already sourced per-mode (published-only or
    // draft-only), so every row shown shares the same published state as the mode itself.
    const sectionsArePublished = mode === 'published';
    const groupsArePublished = mode === 'published';

    const titledCount = sectionsForMode.filter(hasMeaningfulTitle).length;
    const emptyCount  = sectionsForMode.filter(s => s._summary?.kind === 'empty').length;

    // Restore: add the deleted group back to draft_section_groups with default properties.
    const restoreGroup = useCallback(async (groupName) => {
        if (!apiUpdate || !page.id) return;
        setProcessingGroup(groupName);
        try {
            const draftGroups = page.draft_section_groups || [];
            const newGroup = { name: groupName, position: 'content', index: draftGroups.length };
            await apiUpdate({
                data: { id: page.id, draft_section_groups: [...draftGroups, newGroup] },
                config: { format: { app, type: `${patternInstance}|page`, attributes: [] } },
            });
            await onRefresh?.();
        } finally {
            setProcessingGroup(null);
        }
    }, [apiUpdate, page.id, page.draft_section_groups, app, patternInstance, onRefresh]);

    // Delete: remove sections from the page and delete their component rows from the DB.
    const deleteGroup = useCallback(async (groupName, groupSections) => {
        if (!apiUpdate || !page.id) return;
        setProcessingGroup(groupName);
        try {
            const sectionIds = groupSections.map(s => s.id).filter(Boolean);
            for (const id of sectionIds) {
                await apiUpdate({
                    data: { id },
                    config: { format: { app, type: `${patternInstance}|component`, attributes: [] } },
                    requestType: 'delete',
                });
            }
            // Remove the deleted IDs from both sections arrays stored as refs {id, ref}.
            // Not passed as dms-format so updateDMSAttrs doesn't re-process them.
            const idsToRemove = new Set(sectionIds.map(id => +id));
            const filterRefs = refs => (refs || []).filter(ref => !idsToRemove.has(+ref?.id));
            await apiUpdate({
                data: { id: page.id, draft_sections: filterRefs(page.draft_sections), sections: filterRefs(page.sections) },
                config: { format: { app, type: `${patternInstance}|page`, attributes: [] } },
            });
            await onRefresh?.();
        } finally {
            setProcessingGroup(null);
        }
    }, [apiUpdate, page.id, page.draft_sections, page.sections, app, patternInstance, onRefresh]);

    const modeBtn = (id, label) => (
        <UI.Button
            key={id}
            activeStyle={mode === id ? 'segmentOn' : 'segment'}
            onClick={() => setMode(id)}
        >{label}</UI.Button>
    );

    const modeToggle = (
        <div className={t.scopeSeg}>
            {modeBtn('draft',     'Draft')}
            {modeBtn('published', 'Published')}
        </div>
    );

    const rowCtx = { viewUrl, setPreviewSection, t, UI };

    // No group data: render flat list (legacy pages without section groups).
    if (!groupsForMode.length) {
        return (
            <div className={t.sectionsPanel}>
                <div className={t.sectionsPanelInner}>
                    <div className={t.sectionsMeta}>
                        <span>Sections</span>
                        <span className={t.sectionsMetaCount}>
                            {sectionsForMode.length}
                            {titledCount > 0 && ` · ${titledCount} titled`}
                            {emptyCount > 0 && <strong className="text-amber-600 ml-1"> · {emptyCount} empty</strong>}
                        </span>
                        {modeToggle}
                        <div className="flex-1" />
                        <UI.Button activeStyle="small" onClick={editUrl && navigate ? () => navigate(editUrl) : undefined}>
                            + New Section
                        </UI.Button>
                    </div>
                    <div className={t.sectionsScroll}>
                        {sectionsForMode.map((s, i) => renderSectionRow(s, i, { ...rowCtx, isPublished: sectionsArePublished }))}
                    </div>
                </div>
            </div>
        );
    }

    // Group-based rendering.
    // Sections whose group doesn't match any group in groupsForMode are orphaned
    // (their section group was deleted). Orphaned groups show Restore / Delete controls.
    const orphanedByGroup = {};
    sectionsForMode.forEach(s => {
        const grp = s.group || 'default';
        if (!groupNamesForMode.has(grp)) {
            if (!orphanedByGroup[grp]) orphanedByGroup[grp] = [];
            orphanedByGroup[grp].push(s);
        }
    });
    const orphanedGroupNames = Object.keys(orphanedByGroup);

    return (
        <div className={t.sectionsPanel}>
            <div className={t.sectionsPanelInner}>
                <div className={t.sectionsMeta}>
                    <span>Sections</span>
                    <span className={t.sectionsMetaCount}>
                        {sectionsForMode.length}
                        {titledCount > 0 && ` · ${titledCount} titled`}
                        {emptyCount > 0 && <strong className="text-amber-600 ml-1"> · {emptyCount} empty</strong>}
                    </span>
                    {modeToggle}
                    <div className="flex-1" />
                    <UI.Button activeStyle="small" onClick={editUrl && navigate ? () => navigate(editUrl) : undefined}>
                        + New Section
                    </UI.Button>
                </div>

                {groupsForMode.map(group => {
                    const groupSections = sectionsForMode.filter(s =>
                        s.group === group.name || (!s.group && group.name === 'default')
                    );
                    return (
                        <div key={group.name} className={t.sectionGroupBlock}>
                            <div className={groupsArePublished ? t.sectionGroupHeaderPublished : t.sectionGroupHeaderDraft}>
                                <span>{group.displayName || group.name}</span>
                                {group.position && <span className={t.sectionGroupPosition}>{group.position}</span>}
                                {groupsArePublished
                                    ? <span className={t.groupBadgePublished}>published</span>
                                    : <span className={t.groupBadgeDraft}>draft</span>
                                }
                                <span className={t.sectionGroupCount}>
                                    {groupSections.length} section{groupSections.length !== 1 ? 's' : ''}
                                </span>
                            </div>
                            {groupSections.length > 0
                                ? groupSections.map((s, i) => renderSectionRow(s, i, { ...rowCtx, isPublished: sectionsArePublished }))
                                : <div className={t.sectionGroupEmpty}>No sections in this group</div>
                            }
                        </div>
                    );
                })}

                {orphanedGroupNames.map(groupName => {
                    const groupSections = orphanedByGroup[groupName];
                    const isProcessing = processingGroup === groupName;
                    return (
                        <div key={`orphan-${groupName}`} className={t.sectionGroupBlock}>
                            <div className={t.sectionGroupOrphanHeader}>
                                <span>{groupName}</span>
                                <span className={t.sectionGroupPosition}>group deleted</span>
                                <div style={{ flex: 1 }} />
                                <span className={t.sectionGroupCount}>
                                    {groupSections.length} section{groupSections.length !== 1 ? 's' : ''}
                                </span>
                                {isProcessing
                                    ? <span className={t.groupProcessing}>working…</span>
                                    : <>
                                        <UI.Button activeStyle="small" onClick={() => restoreGroup(groupName)}>Restore</UI.Button>
                                        <UI.Button activeStyle="smallDanger" onClick={() => setConfirmDeleteGroup({ groupName, sections: groupSections })}>Delete</UI.Button>
                                      </>
                                }
                            </div>
                            {groupSections.map((s, i) => renderSectionRow(s, i, { ...rowCtx, isPublished: sectionsArePublished }))}
                        </div>
                    );
                })}
            </div>

            {UI?.Modal && confirmDeleteGroup && (
                <UI.Modal
                    open={true}
                    setOpen={(open) => { if (!open) setConfirmDeleteGroup(null); }}
                >
                    <div className={t.deleteModal}>
                        <div className={t.deleteModalTitle}>Delete Group</div>
                        <div className={t.deleteModalDesc}>
                            Delete group <span className={t.deleteModalHighlight}>{confirmDeleteGroup.groupName}</span> and its{' '}
                            <span className={t.deleteModalHighlight}>{confirmDeleteGroup.sections.length} section{confirmDeleteGroup.sections.length !== 1 ? 's' : ''}</span>?
                        </div>
                        <div className={t.deleteModalInfo}>
                            This cannot be undone. The sections will be permanently removed from this page and deleted from the database.
                        </div>
                        <div className={t.deleteModalFooter}>
                            <UI.Button activeStyle="action" onClick={() => setConfirmDeleteGroup(null)}>Cancel</UI.Button>
                            <UI.Button
                                activeStyle="dangerSolid"
                                onClick={() => {
                                    const { groupName, sections: gs } = confirmDeleteGroup;
                                    setConfirmDeleteGroup(null);
                                    deleteGroup(groupName, gs);
                                }}
                            >
                                Delete
                            </UI.Button>
                        </div>
                    </div>
                </UI.Modal>
            )}
        </div>
    );
}

// ─── tree flattening ──────────────────────────────────────────────────────────

function buildFlatTree({ pages, byId, expandedIds, sectionsByPageId, lens, search, scope, toggleExpandRef, typeFilter = '', srcFilter = '', slugFreq = {} }) {
    const roots = pages.filter(p => !p.parent || p.parent === '').sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    const orphans = pages.filter(p => isOrphan(p, byId)).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

    const isFiltering = scope === 'sections' && (search || typeFilter || srcFilter);

    function lensMatch(p) {
        if (lens === 'queue') return needsPublish(p);
        if (lens === 'hidden') return !!p.hide_in_nav;
        if (lens === 'empty') return (sectionsByPageId[String(p.id)] || []).length === 0;
        if (lens === 'orphans') return isOrphan(p, byId);
        if (lens === 'dupes') return !!(p.url_slug && (slugFreq[p.url_slug] || 0) > 1);
        if (lens === 'stale') return p.published === 'draft' && !!(p.updated_at) && (Date.now() - new Date(p.updated_at)) / 86400000 > 90;
        return true;
    }

    function matchSection(s) {
        return sectionMatch(s, { typeFilter, srcFilter, search });
    }

    function pageMatch(p) {
        if (!lensMatch(p)) return false;
        if (scope === 'sections') {
            const pageSections = sectionsByPageId[String(p.id)] || [];
            return pageSections.some(matchSection);
        }
        if (search) {
            return (p.title || '').toLowerCase().includes(search.toLowerCase());
        }
        return true;
    }

    function showsBranch(p) {
        if (pageMatch(p)) return true;
        return pages.filter(c => String(c.parent) === String(p.id)).some(showsBranch);
    }

    const rows = [];

    function walk(p, depth, isOrphan = false) {
        if (!showsBranch(p)) return;
        const isMatch = pageMatch(p);
        const kids = childrenOf(p, byId, pages);
        const isExpanded = expandedIds.has(String(p.id));
        const isGhost = !p.title;
        const allDescendants = descendants(p, byId, pages);
        const pendingBelow = allDescendants.filter(needsPublish).length;
        const allSections = sectionsByPageId[String(p.id)] || [];
        const sections = isFiltering ? allSections.filter(matchSection) : allSections;
        const sectionCount = sections.length;

        rows.push({
            ...p,
            _depth: depth,
            _hasChildren: kids.length > 0,
            _isExpanded: isExpanded,
            _isOrphan: isOrphan,
            _isGhost: isGhost,
            _childCount: kids.length,
            _slug: slugOf(p, byId),
            _pendingBelow: pendingBelow,
            _sectionCount: { count: sectionCount },
            _sections: sections,
            _publishState: { published: p.published || '', hasChanges: !!p.has_changes, isOrphan },
            _dimmed: !isMatch,
            _onToggleExpand: toggleExpandRef.current
                ? () => toggleExpandRef.current(String(p.id))
                : undefined,
        });

        const filtered = lens !== 'all' || search;
        if (isExpanded || (filtered && kids.some(showsBranch))) {
            kids.forEach(c => walk(c, depth + 1));
        }
    }

    roots.forEach(p => walk(p, 0));

    if (orphans.length) {
        orphans.forEach(p => walk(p, 0, true));
    }

    return rows;
}

// ─── PatternPagesEditor ───────────────────────────────────────────────────────

export function PatternPagesEditor({ value = {}, apiLoad, apiUpdate, falcor }) {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const { UI, theme: themeFromContext = {} } = useContext(ThemeContext) || {};
    const { user, subdomain, authPermissions: siteAuthPermissions } = useContext(AdminContext) || {};
    const t = { ...pagesEditorTheme, ...(getComponentTheme(themeFromContext, 'admin.pagesEditor')) };

    // Ensure the Table inside this editor uses the default table theme (which has
    // `openOutHideTitle: true` for the below-row style), since the admin ThemeContext
    // doesn't configure a table theme and would otherwise give the Table an empty {}.
    const tableCtxValue = useMemo(() => ({
        UI,
        theme: { ...themeFromContext, table: tableTheme },
    }), [UI, themeFromContext]);

    const [pages, setPages] = useState([]);
    const [sectionsByPageId, setSectionsByPageId] = useState({});
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [expandedIds, setExpandedIds] = useState(new Set());
    const [search, setSearch] = useState('');
    const [lens, setLens] = useState('all');
    const [scope, setScope] = useState(() => searchParams.get('scope') || 'pages');
    const [typeFilter, setTypeFilter] = useState('');
    const [srcFilter, setSrcFilter] = useState(() => searchParams.get('src') || '');
    const [sectionsExpanded, setSectionsExpanded] = useState(null);
    const [dragId, setDragId] = useState(null);
    const [dropTargetId, setDropTargetId] = useState(null);
    const [previewSection, setPreviewSection] = useState(null);
    const [compById, setCompById] = useState({});
    const [deletingPage, setDeletingPage] = useState(null);

    const patternInstance = useMemo(() => getInstance(value.type), [value.type]);

    // stable ref so tree rows can call toggleExpand without re-creating every row
    const toggleExpandRef = useRef(null);

    const toggleExpand = useCallback((id) => {
        setExpandedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    useEffect(() => {
        toggleExpandRef.current = toggleExpand;
    }, [toggleExpand]);

    const loadAll = useCallback(async () => {
        if (!apiLoad || !falcor || !value.app || !patternInstance) return;
        setLoading(true);
        try {
            // This is a "review before publish" surface — serving stale Falcor cache here is
            // actively dangerous (a bulk-publish would ship whatever's cached, not reality), so
            // always force a fresh fetch instead of trusting whatever's already in the client
            // cache. Covers not just this pattern's own Sync-to-Pages action (which also
            // invalidates on its own success — see filterEditor.jsx) but any other out-of-band
            // write to these rows (CLI, another tab/session) landing between page loads. Mirrors
            // the same invalidate-before-get pattern api/index.js already uses for UDA data.
            await falcor.invalidate(['dms', 'data', `${value.app}+${patternInstance}|page`]);
            await falcor.invalidate(['dms', 'data', `${value.app}+${patternInstance}|component`]);
            // Step 1: fetch pages
            const pageItems = await apiLoad({
                format: { app: value.app, type: `${patternInstance}|page`, attributes: [] },
                children: [{ action: 'list', path: '/*' }]
            }, '/').catch(() => []);
            console.log('pages', pageItems)
            // Step 2: collect every unique section ID referenced by any page
            // (union of draft_sections and sections so we cover both sets)
            const allRefs = [];
            const seenIds = new Set();
            (pageItems || []).forEach(page => {
                const combined = [...(page.draft_sections || []), ...(page.sections || [])];
                combined.forEach(ref => {
                    if (ref == null) return;
                    const id = typeof ref === 'object' ? String(ref.id) : String(ref);
                    if (!seenIds.has(id)) { seenIds.add(id); allRefs.push(ref); }
                });
            });

            // Step 3: fetch exactly those sections by ID + history in parallel
            const [compByIdMap, historyByPageId] = await Promise.all([
                loadSectionsByRefs(allRefs, value.app, falcor),
                loadPageHistory(pageItems, falcor),
            ]);
            setCompById(compByIdMap);

            const enrichedPages = (pageItems || []).map(p => {
                const hist = historyByPageId[String(p.id)];
                return {
                    ...p,
                    hide_in_nav: !!p.hide_in_nav,
                    _updatedAt: formatUpdatedAt(p.updated_at),
                    _lastPublished: hist?.lastPublished ?? null,
                    _lastPublishedBy: hist?.lastPublishedBy ?? null,
                };
            });
            setPages(enrichedPages);

            // Use draft_sections if available, fall back to published sections.
            const grouped = {};
            enrichedPages.forEach(page => {
                const sectionRefs = (page.draft_sections?.length ? page.draft_sections : page.sections) || [];
                const sections = sectionRefs
                    .map(ref => resolveCompRef(ref, compByIdMap))
                    .filter(Boolean)
                    .map(enrichSection);
                if (sections.length > 0) grouped[String(page.id)] = sections;
            });
            setSectionsByPageId(grouped);
        } finally {
            setLoading(false);
        }
    }, [falcor, apiLoad, value.app, patternInstance]);

    useEffect(() => {
        loadAll();
    }, [loadAll]);

    const byId = useMemo(() => {
        const map = {};
        pages.forEach(p => { map[String(p.id)] = p; });
        return map;
    }, [pages]);

    const slugFreq = useMemo(() => {
        const map = {};
        pages.forEach(p => { if (p.url_slug) map[p.url_slug] = (map[p.url_slug] || 0) + 1; });
        return map;
    }, [pages]);

    // Header stat strip: total pages, live (non-draft) pages, deepest nav level.
    const pageStats = useMemo(() => {
        let maxDepth = 0;
        const depthOf = (p, seen = new Set()) => {
            if (p.parent == null || p.parent === '' || seen.has(String(p.id))) return 0;
            const parent = byId[String(p.parent)];
            if (!parent) return 0;
            seen.add(String(p.id));
            return 1 + depthOf(parent, seen);
        };
        pages.forEach(p => { maxDepth = Math.max(maxDepth, depthOf(p)); });
        return {
            total: pages.length,
            published: pages.filter(p => p.published !== 'draft').length,
            levelsDeep: pages.length ? maxDepth + 1 : 0,
        };
    }, [pages, byId]);

    const tableData = useMemo(() => buildFlatTree({
        pages, byId, expandedIds, sectionsByPageId, lens, search, scope, toggleExpandRef, typeFilter, srcFilter, slugFreq
    }), [pages, byId, expandedIds, sectionsByPageId, lens, search, scope, typeFilter, srcFilter, slugFreq]);
    console.log('table data', tableData)
    // Available types and sources for section-scope filter dropdowns
    const sectionFilterOptions = useMemo(() => {
        const types = new Set();
        const sources = {};
        let anySourceCount = 0;
        Object.values(sectionsByPageId).forEach(sections => {
            sections.forEach(s => {
                const et = s.element?.['element-type'];
                if (et) types.add(et);
                if (s._sourceName) {
                    sources[s._sourceName] = (sources[s._sourceName] || 0) + 1;
                    anySourceCount++;
                }
            });
        });
        return {
            types: [...types].sort(),
            sources: Object.entries(sources).sort((a, b) => b[1] - a[1]),
            anySourceCount,
        };
    }, [sectionsByPageId]);

    // ── hide_in_nav toggle ────────────────────────────────────────────────────
    const handleUpdateItem = useCallback(async (unused1, unused2, itemOrItems) => {
        const items = Array.isArray(itemOrItems) ? itemOrItems : [itemOrItems];
        for (const item of items) {
            if (!item?.id) continue;
            // data ->> 'hide_in_nav' returns the string 'false' (truthy!) for JSON false.
            // Store null instead so the field is absent/null and the nav filter (!hide_in_nav) works correctly.
            const hide_in_nav = item.hide_in_nav || null;
            await apiUpdate({
                data: { id: item.id, hide_in_nav },
                config: { format: { app: value.app, type: `${patternInstance}|page`, attributes: [] } },
            });
            setPages(prev => prev.map(p => String(p.id) === String(item.id) ? { ...p, hide_in_nav } : p));
        }
    }, [apiUpdate, value.app, patternInstance]);

    // ── publish page ──────────────────────────────────────────────────────────
    const publishPage = useCallback(async (page) => {
        if (!page?.id) return;

        const freshPage = await fetchFreshPage(falcor, value.app, page.id);
        if (!freshPage) return;
        const freshCompById = await fetchFreshCompById(falcor, value.app, freshPage.draft_sections);

        const draftRefs = freshPage.draft_sections || [];
        const newSections = draftRefs
            .map(ref => resolveCompRef(ref, freshCompById))
            .filter(Boolean)
            .map(stripCompIdentity);

        const publishData = {
            id: freshPage.id,
            has_changes: false,
            published: '',
            section_groups: cloneDeep(freshPage.draft_section_groups) ?? freshPage.section_groups,
            dataSources: cloneDeep(freshPage.draft_dataSources) ?? freshPage.dataSources,
            history: appendHistoryEntry(freshPage.history, 'published changes.', user),
        };

        // `history` must be resolved into a real `{id, ref}` pointer (a `page-edit` row), the
        // same way the single-page editor's own publish/discard get it via page.format.js's
        // default attributes list — this bulk panel builds its own narrower `formatAttributes`
        // per call and previously omitted `history` entirely, so it was written as an inert
        // inline blob instead, which is why Activity tab (and "Last Published") always read
        // empty for pages managed exclusively through this panel. See memory
        // `project_page_history_duplicated_patterns_bug.md`.
        const formatAttributes = [{
            key: 'history',
            type: 'dms-format',
            format: `${value.app}+${patternInstance}|page-edit`,
        }];
        if (newSections.length > 0) {
            publishData.sections = newSections;
            formatAttributes.push({
                key: 'sections',
                type: 'dms-format',
                isArray: true,
                format: `${value.app}+${patternInstance}|component`,
            });
        }

        await apiUpdate({
            data: publishData,
            config: { format: { app: value.app, type: `${patternInstance}|page`, attributes: formatAttributes } },
        });
        await loadAll();
    }, [apiUpdate, falcor, value.app, patternInstance, loadAll, user]);

    // ── discard changes ───────────────────────────────────────────────────────
    const discardPage = useCallback(async (page) => {
        if (!page?.id) return;

        const freshPage = await fetchFreshPage(falcor, value.app, page.id);
        if (!freshPage) return;
        const freshCompById = await fetchFreshCompById(falcor, value.app, freshPage.sections);

        // Revert draft sections to the published sections
        const publishedRefs = freshPage.sections || [];
        const revertedSections = publishedRefs
            .map(ref => resolveCompRef(ref, freshCompById))
            .filter(Boolean)
            .map(stripCompIdentity);

        const formatAttributes = [{
            key: 'history',
            type: 'dms-format',
            format: `${value.app}+${patternInstance}|page-edit`,
        }];
        if (revertedSections.length > 0) {
            formatAttributes.push({
                key: 'draft_sections',
                type: 'dms-format',
                isArray: true,
                format: `${value.app}+${patternInstance}|component`,
            });
        }

        await apiUpdate({
            data: {
                id: freshPage.id,
                has_changes: false,
                published: '',
                draft_sections: revertedSections,
                draft_section_groups: freshPage.section_groups,
                history: appendHistoryEntry(freshPage.history, 'discarded changes.', user),
            },
            config: { format: { app: value.app, type: `${patternInstance}|page`, attributes: formatAttributes } },
        });
        await loadAll();
    }, [apiUpdate, falcor, value.app, patternInstance, loadAll, user]);

    // ── duplicate page ────────────────────────────────────────────────────────
    const duplicatePage = useCallback(async (page) => {
        if (!page?.id) return;

        const freshPage = await fetchFreshPage(falcor, value.app, page.id);
        if (!freshPage) return;

        // Prefer draft sections; fall back to published sections
        const sourceRefs = (freshPage.draft_sections?.length ? freshPage.draft_sections : freshPage.sections) || [];
        const freshCompById = await fetchFreshCompById(falcor, value.app, sourceRefs);
        const clonedSections = sourceRefs
            .map(ref => resolveCompRef(ref, freshCompById))
            .filter(Boolean)
            .map(stripCompIdentity);

        const siblings = pages.filter(p => String(p.parent ?? '') === String(freshPage.parent ?? ''));
        const maxIndex = siblings.reduce((max, p) => Math.max(max, p.index ?? 0), 0);
        const newIndex = maxIndex + 1;
        const newTitle = (freshPage.title || 'Page') + ' Copy';
        const url_slug = computeUrlSlug(newTitle, pages, newIndex, freshPage.parent);

        const formatAttributes = [{
            key: 'history',
            type: 'dms-format',
            format: `${value.app}+${patternInstance}|page-edit`,
        }];
        if (clonedSections.length > 0) {
            formatAttributes.push({
                key: 'draft_sections',
                type: 'dms-format',
                isArray: true,
                format: `${value.app}+${patternInstance}|component`,
            });
        }

        await apiUpdate({
            data: {
                title: newTitle,
                parent: freshPage.parent || null,
                index: newIndex,
                published: 'draft',
                url_slug,
                draft_sections: clonedSections,
                sections: [],
                section_groups: freshPage.section_groups,
                draft_section_groups: freshPage.draft_section_groups ?? freshPage.section_groups,
                dataSources: freshPage.dataSources,
                draft_dataSources: freshPage.draft_dataSources ?? freshPage.dataSources,
                history: appendHistoryEntry(null, 'created duplicate page.', user),
            },
            config: { format: { app: value.app, type: `${patternInstance}|page`, attributes: formatAttributes } },
        });
        await loadAll();
    }, [apiUpdate, falcor, value.app, patternInstance, pages, loadAll, user]);

    // ── delete page ───────────────────────────────────────────────────────────
    // Deleting a page deletes its child pages, recursively (owner, 2026-11-13; safe-delete-removes-rows.md, F3).
    // The plan lists the page and every descendant (by `parent`) with its section count; a page this user may
    // not delete (`edit-page` on the pattern's grants merged with the page's own) blocks the whole delete.
    const deletePlan = useMemo(() => {
        if (!deletingPage) return null;
        const patternAuth = resolveSubdomainAuthPermissions(value.authPermissions, subdomain || '');
        const pageAuth = (raw) => {
            if (raw && typeof raw === 'object') return raw;
            try { return raw ? JSON.parse(raw) : undefined; } catch { return undefined; }
        };
        const sectionCount = p => new Set([...(Array.isArray(p.draft_sections) ? p.draft_sections : []), ...(Array.isArray(p.sections) ? p.sections : [])]
            .map(r => String(r?.id ?? r))).size;
        const rows = [{ row: deletingPage, depth: 0 }, ...descendantsOf(deletingPage.id, pages, 'parent')];
        const items = rows.map(({ row, depth }) => {
            // the page rule's delete, on the pattern's grants with the page's own spread over them
            const canDelete = can({
                user, app: value.app, rule: getPatternType(value.pattern_type)?.authRules?.page,
                owners: { 'ancestor:pattern': patternAuth, site: siteAuthPermissions },
                op: 'delete', row: { ...row, authPermissions: pageAuth(row.authPermissions) },
            }).allow;
            const n = sectionCount(row);
            return {
                id: row.id,
                label: `${depth ? '— '.repeat(depth) : ''}${row.title || `Page ${row.id}`}`,
                detail: `${n} section${n === 1 ? '' : 's'}`,
                blocked: !canDelete,
                reason: canDelete ? undefined : 'no permission to delete',
            };
        });
        return { items, descendantIds: rows.slice(1).map(({ row }) => row.id) };
    }, [deletingPage, pages, value.authPermissions, subdomain, user]);

    const deletePage = useCallback(async (page, descendantIds = []) => {
        if (!page?.id) return;
        // one call for the page and its descendants: the server judges every id and deletes all or nothing
        await apiUpdate({
            data: { id: page.id, delete_with: descendantIds },
            config: {
                format: { app: value.app, type: `${patternInstance}|page`, attributes: [] },
            },
            requestType: 'delete'
        });
        const doomed = new Set([page.id, ...descendantIds].map(String));
        setPages(prev => prev.filter(p => !doomed.has(String(p.id))));
        setSectionsByPageId(prev => {
            const next = { ...prev };
            for (const id of doomed) delete next[id];
            return next;
        });
        setDeletingPage(null);
    }, [apiUpdate, value.app, patternInstance]);

    // ── add page ──────────────────────────────────────────────────────────────
    const handleAddPage = useCallback(async () => {
        if (!patternInstance || saving) return;
        setSaving(true);
        try {
            const maxIndex = pages
                .filter(p => !p.parent || p.parent === '')
                .reduce((max, p) => Math.max(max, p.index ?? 0), 0);
            const newIndex = maxIndex + 1;
            const title = 'New Page';
            const url_slug = computeUrlSlug(title, pages, newIndex, null);

            await apiUpdate({
                data: { title, parent: null, index: newIndex, published: 'draft', url_slug },
                config: { format: { app: value.app, type: `${patternInstance}|page`, attributes: [] } },
            });
            if (value.base_url) {
                // navigate(`${value.base_url}/edit/${url_slug}`);
            } else {
                await loadAll();
            }
        } finally {
            setSaving(false);
        }
    }, [pages, value.app, value.base_url, patternInstance, apiUpdate, loadAll, saving, navigate]);

    // ── drag to reorder ───────────────────────────────────────────────────────
    const handleRowDragStart = useCallback((e, rowData) => {
        if (!rowData?.id || rowData._isGroupBand) return;
        setDragId(String(rowData.id));
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(rowData.id));
    }, []);

    const handleRowDragOver = useCallback((e, rowData) => {
        if (!rowData?.id || rowData._isGroupBand) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setDropTargetId(String(rowData.id));
    }, []);

    const handleRowDrop = useCallback(async (e, dropRow) => {
        e.preventDefault();
        const sourceIdStr = e.dataTransfer.getData('text/plain') || dragId;
        const dropIdStr = dropRow?.id ? String(dropRow.id) : null;
        setDragId(null);
        setDropTargetId(null);

        if (!sourceIdStr || !dropIdStr || sourceIdStr === dropIdStr) return;

        const sourcePage = byId[sourceIdStr];
        const dropPage = byId[dropIdStr];
        if (!sourcePage || !dropPage) return;

        // Only allow same-parent reordering
        const sourceParent = String(sourcePage.parent ?? '');
        const dropParent = String(dropPage.parent ?? '');
        if (sourceParent !== dropParent) return;

        // Siblings (same parent), sorted by current index, excluding the dragged page
        const siblings = pages
            .filter(p => String(p.parent ?? '') === sourceParent && String(p.id) !== sourceIdStr)
            .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

        // Insert before the drop target
        const dropIdx = siblings.findIndex(p => String(p.id) === dropIdStr);
        const prevSibling = siblings[dropIdx - 1];
        const nextSibling = siblings[dropIdx]; // this is the drop target itself

        let newIndex;
        if (!prevSibling) {
            newIndex = (nextSibling?.index ?? 0) - 1;
        } else if (!nextSibling) {
            newIndex = (prevSibling?.index ?? 0) + 1;
        } else {
            newIndex = ((prevSibling.index ?? 0) + (nextSibling.index ?? 0)) / 2;
        }

        // Update local state immediately for snappy UX
        setPages(prev => prev.map(p =>
            String(p.id) === sourceIdStr ? { ...p, index: newIndex } : p
        ));

        // Persist to server
        await apiUpdate({
            data: { id: sourceIdStr, index: newIndex },
            config: { format: { app: value.app, type: `${patternInstance}|page`, attributes: [] } },
        });
    }, [dragId, byId, pages, value.app, patternInstance, apiUpdate]);

    const handleRowDragEnd = useCallback(() => {
        setDragId(null);
        setDropTargetId(null);
    }, []);

    // Bulk-publish selection — see src/dms/planning/tasks/current/pattern-filter-sync.md
    // Decision 4. Only meaningful in the "queue" lens; publishPage() is already a fast
    // synchronous apiUpdate per page, so a client-side sequential loop (no dms/tasks queue)
    // is enough — matches the plan's stated design (no server-side job needed for this part).
    const [selectedIds, setSelectedIds] = useState(new Set());
    const [publishingSelected, setPublishingSelected] = useState(false);
    const [publishSelectedResult, setPublishSelectedResult] = useState(null);

    const toggleSelected = useCallback((pageId) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            const key = String(pageId);
            if (next.has(key)) next.delete(key); else next.add(key);
            return next;
        });
    }, []);

    const selectAllInQueue = useCallback(() => {
        setSelectedIds(new Set(pages.filter(needsPublish).map(p => String(p.id))));
    }, [pages]);

    const clearSelection = useCallback(() => setSelectedIds(new Set()), []);

    const publishSelected = useCallback(async () => {
        const targets = pages.filter(p => needsPublish(p) && selectedIds.has(String(p.id)));
        if (!targets.length) return;
        setPublishingSelected(true);
        setPublishSelectedResult(null);
        let succeeded = 0, failed = 0;
        for (const page of targets) {
            try {
                await publishPage(page);
                succeeded++;
            } catch (e) {
                failed++;
            }
        }
        setPublishingSelected(false);
        setPublishSelectedResult(`${succeeded} of ${targets.length} published${failed ? `, ${failed} failed` : ''}`);
        setSelectedIds(new Set());
    }, [pages, selectedIds, publishPage]);

    const SelectCheckboxComp = useCallback(({ row: page }) => {
        if (!page || page._isGroupBand || !needsPublish(page)) return null;
        const key = String(page.id);
        const CheckboxEdit = UI.ColumnTypes.checkbox.EditComp;
        return (
            <CheckboxEdit
                value={selectedIds.has(key)}
                onChange={() => toggleSelected(page.id)}
                onClick={(e) => e.stopPropagation()}
            />
        );
    }, [UI, selectedIds, toggleSelected]);

    // counts for lens chips
    const counts = useMemo(() => ({
        queue: pages.filter(needsPublish).length,
        empty: pages.filter(p => (sectionsByPageId[String(p.id)] || []).length === 0).length,
        orphans: pages.filter(p => isOrphan(p, byId)).length,
        hidden: pages.filter(p => p.hide_in_nav).length,
        dupes: pages.filter(p => p.url_slug && (slugFreq[p.url_slug] || 0) > 1).length,
        stale: pages.filter(p =>
            p.published === 'draft' &&
            p.updated_at &&
            (Date.now() - new Date(p.updated_at)) / 86400000 > 90
        ).length,
    }), [pages, sectionsByPageId, byId, slugFreq]);

    const expandAll = useCallback(() => {
        setExpandedIds(new Set(pages.filter(p => pages.some(c => String(c.parent) === String(p.id))).map(p => String(p.id))));
    }, [pages]);

    const hasActiveFilters = lens !== 'all' || scope !== 'pages' || search || typeFilter || srcFilter || searchParams.size > 0;

    const clearFilters = useCallback(() => {
        setLens('all');
        setScope('pages');
        setSearch('');
        setTypeFilter('');
        setSrcFilter('');
        if (searchParams.size > 0) setSearchParams({}, { replace: true });
    }, [searchParams, setSearchParams]);

    const collapseAll = useCallback(() => setExpandedIds(new Set()), []);

    const gridRef = useRef(null);

    // SectionsPanel bound to theme, page context, navigate, and preview
    const SectionsPanelComp = useCallback(({ row: page }) => (
        <SectionsPanel
            page={page}
            baseUrl={value.base_url}
            navigate={navigate}
            setPreviewSection={setPreviewSection}
            apiUpdate={apiUpdate}
            app={value.app}
            patternInstance={patternInstance}
            onRefresh={loadAll}
            compById={compById}
            t={t}
        />
    ), [t, value.base_url, value.app, navigate, setPreviewSection, apiUpdate, patternInstance, loadAll, compById]);

    // Page-level action buttons (Publish / Discard / Duplicate / Edit / Delete) in a popup menu
    const PageActionsComp = useCallback(({ row: page }) => {
        if (!page || page._isGroupBand) return null;
        const hasChanges = needsPublish(page);
        const pageSlug = page.url_slug || '';
        const editUrl = value.base_url && pageSlug ? `${value.base_url}/edit/${pageSlug}` : null;
        const viewUrl = value.base_url && pageSlug ? `${value.base_url}/${pageSlug}` : null;

        return (
            <span className={t.rowActions}>
                {viewUrl && (
                    <a href={viewUrl} target="_blank" rel="noopener noreferrer" aria-label="View page" className={t.rowIconBtn}>
                        <UI.Icon icon="Eye" className="w-4 h-4" />
                    </a>
                )}
                {editUrl && (
                    <UI.Button activeStyle="iconRow" aria-label="Edit page" onClick={() => navigate(editUrl)}>
                        <UI.Icon icon="PencilIcon" className="w-4 h-4" />
                    </UI.Button>
                )}
                <UI.Popup
                    button={<UI.Button activeStyle="iconRow" aria-label="More actions">⋯</UI.Button>}
                    preferredPosition="bottom"
                >
                    {({ setOpen }) => (
                        <div className={t.actionsMenu}>
                            {hasChanges && (
                                <>
                                    <UI.Button activeStyle="menuItem" onClick={() => { publishPage(page); setOpen(false); }}>Publish</UI.Button>
                                    <UI.Button activeStyle="menuItemWarn" onClick={() => { discardPage(page); setOpen(false); }}>Discard</UI.Button>
                                </>
                            )}
                            {editUrl && (
                                <UI.Button activeStyle="menuItem" onClick={() => { navigate(editUrl); setOpen(false); }}>Edit</UI.Button>
                            )}
                            <UI.Button activeStyle="menuItem" onClick={() => { duplicatePage(page); setOpen(false); }}>Duplicate</UI.Button>
                            <div className={t.actionsMenuSep} />
                            <UI.Button activeStyle="menuItemDanger" onClick={() => { setDeletingPage(page); setOpen(false); }}>Delete</UI.Button>
                        </div>
                    )}
                </UI.Popup>
            </span>
        );
    }, [t, UI, value.base_url, navigate, publishPage, discardPage, duplicatePage, setDeletingPage]);

    const columns = useMemo(() => [
        ...(lens === 'queue' ? [
            { name: '_select', display_name: ' ', show: true, type: 'ui', size: 32, Comp: SelectCheckboxComp },
        ] : []),
        { name: 'title',           display_name: 'Page',           show: true, type: 'tree_node'},
        { name: '_publishState',   display_name: 'State',          show: true, type: 'publish_state',  size: 120 },   // pill + changes dot + the cell's px-4
        { name: '_lastPublished',  display_name: 'Last Published', show: true, type: 'last_published',  size: 120 },
        { name: '_updatedAt',      display_name: 'Modified',       show: true, type: 'text',            size: 100 },
        { name: 'hide_in_nav',     display_name: 'In Nav',    show: true, type: 'switch',         size: 80,
          allowEditInView: true, trueValue: false },
        { name: '_sectionCount',   display_name: 'Sections',  show: true, type: 'sections_chip',  size: 90,
          openOutTrigger: true },
        { name: '_actions',        display_name: ' ',                 show: true, type: 'ui',             size: 96,
            Comp: PageActionsComp },
        { name: '_sections',       display_name: 'Sections',  show: true, type: 'ui',
          Comp: SectionsPanelComp, openOut: true },
    ], [SectionsPanelComp, PageActionsComp, SelectCheckboxComp, lens]);

    const lenses = [
        { id: 'all',     label: 'All Pages' },
        { id: 'queue',   label: 'To Publish',  count: counts.queue, warn: true },
        { id: 'empty',   label: 'Empty',        count: counts.empty },
        { id: 'orphans', label: 'Orphans',      count: counts.orphans, warn: true },
        { id: 'hidden',  label: 'Off Nav',      count: counts.hidden },
        { id: 'dupes',   label: 'Dupe Slugs',   count: counts.dupes,  warn: counts.dupes > 0 },
        { id: 'stale',   label: 'Stale Drafts', count: counts.stale },
    ];

    return (
        <div className={t.wrapper}>
            {/* header: pattern identity + page/published/depth stats */}
            <div className={t.header}>
                <div className={t.headerTitleWrap}>
                    <div className={t.headerTitleRow}>
                        <h1 className={t.headerTitle}>Pages</h1>
                    </div>
                    <p className={t.headerSubtitle}>
                        {pageStats.total} page{pageStats.total !== 1 ? 's' : ''} · nav order · the tree is the source of truth
                    </p>
                </div>
                <div className={t.statsBar}>
                    <div className={t.statCell}>
                        <p className={t.statValue}>{pageStats.total}</p>
                        <p className={t.statLabel}>pages</p>
                    </div>
                    <div className={t.statCell}>
                        <p className={t.statValue}>{pageStats.published}</p>
                        <p className={t.statLabel}>published</p>
                    </div>
                    <div className={t.statCell}>
                        <p className={t.statValue}>{pageStats.levelsDeep}</p>
                        <p className={t.statLabel}>levels deep</p>
                    </div>
                </div>
            </div>

            {/* toolbar */}
            <div className={t.toolbar}>
                {/* row 1: search (grows) + the primary "add page" action right next to it — matches
                    the mockup's `pages-toolbar` row */}
                <div className={t.toolbarRow1}>
                    <div className={t.searchWrap}>
                        <svg className={t.searchIcon} width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                            <circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/>
                        </svg>
                        <UI.Input
                            type="text"
                            activeStyle="search"
                            placeholder={scope === 'sections' ? 'Search sections & sources…' : 'Search page titles…'}
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                        />
                    </div>
                    <UI.Button
                        activeStyle="primary"
                        onClick={handleAddPage}
                        disabled={saving}
                    >
                        {saving ? 'Adding…' : '+ New Page'}
                    </UI.Button>
                </div>

                {/* row 2: lens/quick-filter chips + scope + secondary controls */}
                <div className={t.toolbarRow2}>
                    <div className={t.lensBar}>
                        {lenses.map(l => {
                            const isActive = lens === l.id;
                            return (
                                <UI.Button
                                    key={l.id}
                                    activeStyle={isActive ? 'chipOn' : 'chip'}
                                    onClick={() => setLens(l.id)}
                                >
                                    {l.label}
                                    {l.count != null && (
                                        <span className={isActive ? t.lensCountActive : t.lensCount}>
                                            {l.count}
                                        </span>
                                    )}
                                </UI.Button>
                            );
                        })}
                    </div>

                    <div className={t.divider} />

                    <div className={t.scopeSeg}>
                        {['pages', 'sections'].map(s => (
                            <UI.Button
                                key={s}
                                activeStyle={scope === s ? 'segmentOn' : 'segment'}
                                onClick={() => {
                                    setScope(s);
                                    setSearch('');
                                    setTypeFilter('');
                                    setSrcFilter('');
                                }}
                            >
                                {s.charAt(0).toUpperCase() + s.slice(1)}
                            </UI.Button>
                        ))}
                    </div>

                    {scope === 'sections' && (
                        <>
                            <div className="w-36">
                                <UI.Select
                                    value={typeFilter}
                                    onChange={val => setTypeFilter(val ?? '')}
                                    placeholder="All types"
                                    options={sectionFilterOptions.types.map(type => ({ label: type, value: type }))}
                                    allowDeselect
                                />
                            </div>
                            <div className="w-52">
                                <UI.Select
                                    value={srcFilter}
                                    onChange={val => setSrcFilter(val ?? '')}
                                    placeholder="All sections"
                                    options={[
                                        { label: `Any data source (${sectionFilterOptions.anySourceCount})`, value: '__any__' },
                                        ...sectionFilterOptions.sources.map(([name, count]) => ({ label: `${name} (${count})`, value: name })),
                                    ]}
                                    allowDeselect
                                />
                            </div>
                        </>
                    )}

                    {hasActiveFilters && (
                        <UI.Button activeStyle="small" onClick={clearFilters}>✕ Clear Filters</UI.Button>
                    )}

                    {lens === 'queue' && counts.queue > 0 && (
                        <>
                            <UI.Button activeStyle="small" onClick={selectAllInQueue}>Select All ({counts.queue})</UI.Button>
                            {selectedIds.size > 0 && (
                                <>
                                    <UI.Button activeStyle="small" onClick={clearSelection}>Clear Selection</UI.Button>
                                    <UI.Button
                                        activeStyle="primary"
                                        onClick={publishSelected}
                                        disabled={publishingSelected}
                                    >
                                        {publishingSelected ? 'Publishing…' : `Publish Selected (${selectedIds.size})`}
                                    </UI.Button>
                                </>
                            )}
                            {publishSelectedResult && (
                                <span className={t.lensCount}>{publishSelectedResult}</span>
                            )}
                        </>
                    )}

                    <div className="flex-1" />

                    <UI.Button activeStyle="small" onClick={expandAll}>Expand All</UI.Button>
                    <UI.Button activeStyle="small" onClick={collapseAll}>Collapse All</UI.Button>
                    <UI.Button activeStyle="small" onClick={() => setSectionsExpanded(true)}>Expand Sections</UI.Button>
                    <UI.Button activeStyle="small" onClick={() => setSectionsExpanded(false)}>Collapse Sections</UI.Button>
                </div>
            </div>

            {/* table */}
            <div className={t.tableWrap} ref={gridRef}>
                {loading ? (
                    <div className={t.loadingWrap}>Loading pages…</div>
                ) : (
                    <ThemeContext.Provider value={tableCtxValue}>
                        <Table
                            gridRef={gridRef}
                            columns={columns}
                            data={tableData}
                            activeStyle="below-row"
                            display={{ showGutters: false, virtualizeColumns: false, ...(sectionsExpanded !== null && { openOutDefaultOpen: sectionsExpanded }) }}
                            allowEdit={false}
                            isActive={true}
                            updateItem={handleUpdateItem}
                            onRowDragStart={handleRowDragStart}
                            onRowDragOver={handleRowDragOver}
                            onRowDrop={handleRowDrop}
                            onRowDragEnd={handleRowDragEnd}
                        />
                    </ThemeContext.Provider>
                )}
            </div>

            {/* footer */}
            <div className={t.footer}>
                {scope === 'sections' && (typeFilter || srcFilter || search)
                    ? (() => {
                        const matchPages = tableData.filter(r => !r._isGroupBand);
                        const matchSections = matchPages.reduce((a, r) => a + (r._sections?.length || 0), 0);
                        return `${matchSections} sections across ${matchPages.length} pages`;
                    })()
                    : `${pages.length} pages · ${Object.values(sectionsByPageId).reduce((a, b) => a + b.length, 0)} sections`
                }
            </div>

            {/* element preview modal */}
            {UI?.Modal && previewSection && (() => {
                const elementType = previewSection.element?.['element-type'] || previewSection['element-type'] || 'Lexical';
                const typeKey = TYPE_BADGE_CLASS[elementType] || 'badgeLexical';
                const levelNum = previewSection.level != null ? +previewSection.level : null;
                return (
                    <UI.Modal
                        open={true}
                        setOpen={(open) => { if (!open) setPreviewSection(null); }}
                        className={t.previewPanel}
                    >
                        <div className={t.previewHeader}>
                            <div>
                                <div className={t.previewTitle}>
                                    {previewSection.title || '(untitled section)'}
                                </div>
                                <div className={t.previewMeta}>
                                    <span className={`${t.badgeBase} ${t[typeKey]}`}>{elementType}</span>
                                    {previewSection.is_draft && (
                                        <span className="text-[10px] text-amber-600 font-semibold uppercase tracking-wide">Draft</span>
                                    )}
                                </div>
                            </div>
                        </div>
                        <div className={t.previewBody}>
                            {previewSection._sourceName && (
                                <div className={t.previewRow}>
                                    <span className={t.previewLabel}>Source</span>
                                    <span className={`${t.previewValue} ${t.srcLabel}`}>{previewSection._sourceName}</span>
                                </div>
                            )}
                            {previewSection._viewChip && (
                                <div className={t.previewRow}>
                                    <span className={t.previewLabel}>View</span>
                                    <span className={`${t.previewValue} font-mono text-[11px]`}>
                                        v{previewSection._viewChip.view}{previewSection._viewChip.fresh ? ' ✓' : ''}
                                    </span>
                                </div>
                            )}
                            {previewSection._summary && previewSection._summary.kind !== 'empty' && (
                                <div className={`${t.previewRow} items-start`}>
                                    <span className={`${t.previewLabel} mt-0.5`}>Content</span>
                                    <span className={`${t.previewValue} whitespace-pre-wrap italic text-gray-500 max-h-48 overflow-y-auto`}>
                                        {previewSection._summary.text}
                                    </span>
                                </div>
                            )}
                            {levelNum != null && (
                                <div className={t.previewRow}>
                                    <span className={t.previewLabel}>Level</span>
                                    <span className={t.previewValue}>
                                        {levelNum === 0 ? 'Hidden' : `H${levelNum}`}
                                    </span>
                                </div>
                            )}
                        </div>
                        <div className={t.previewFooter}>
                            {previewSection._pageViewUrl && (
                                <a
                                    href={`${previewSection._pageViewUrl}#${previewSection.id}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className={t.previewLink}
                                >
                                    View ↗
                                </a>
                            )}
                            <UI.Button activeStyle="small" onClick={() => setPreviewSection(null)}>
                                Close
                            </UI.Button>
                        </div>
                    </UI.Modal>
                );
            })()}

            {/* delete confirmation: the page and every descendant page, each with its section count */}
            {UI?.DeleteModal && deletingPage && deletePlan && (() => {
                const children = deletePlan.items.length - 1;
                const blockedItems = deletePlan.items.filter(i => i.blocked);
                return (
                    <UI.DeleteModal
                        open={true}
                        setOpen={(open) => { if (!open) setDeletingPage(null); }}
                        title={`Delete ${deletingPage.title || '(untitled)'}`}
                        prompt={children
                            ? `This page has ${children} child page${children === 1 ? '' : 's'}. ${children === 1 ? 'It is' : 'They are'} deleted with it, with all their sections and history. This cannot be undone.`
                            : 'This cannot be undone. The page and its sections will be permanently removed.'}
                        items={children || blockedItems.length ? deletePlan.items : undefined}
                        itemsTitle="Pages that will be deleted"
                        blockedNote={blockedItems.length
                            ? `Can't delete: you don't have permission to delete ${blockedItems.map(i => `"${i.label.replace(/^(— )+/, '')}"`).join(', ')}. Nothing will be deleted.`
                            : undefined}
                        onDelete={() => deletePage(deletingPage, deletePlan.descendantIds)}
                    />
                );
            })()}
        </div>
    );
}
