import React, {useContext, useEffect, useRef, useState} from "react"
import {get, isEqual} from "lodash-es"

import {getComponentTheme, ThemeContext} from "../../../../ui/useTheme";
import {AuthContext} from "../../../auth/context";
import {CMSContext, PageContext, ComponentContext, DataSourceContext} from '../../context'
import {getPageAuthPermissions, slugifyAnchor} from "../../pages/_utils";
import {getSectionMenuItems} from './sectionMenu'
import {getSectionHeaderExtensions} from './sectionHeaderExtensions'
import {
    getHelpTextArray,
    initialState,
    isJson,
    sectionToken,
    sectionTitleClass
} from './section_utils'
import {
    DeleteModal,
    HelpTextEditPopups,
    ViewSectionHeader
} from './section_components'
import Component from "./components";
import {useImmer} from "use-immer";
import { getRegisteredComponents } from './componentRegistry'

/**
 * Resolve the section's height setting against the theme's `heights` preset
 * map and produce inline styles for the wrapper + contentWrapper.
 *
 * Backwards compatibility contract: when no height is set (`heightKey` is
 * falsy or 'auto'), this MUST return `{}` for both styles — callers spread
 * the result, so `{}` produces no inline style at all and the rendered HTML
 * is byte-identical to pre-feature behaviour. This is load-bearing — see
 * planning/tasks/current/section-height-setting.md.
 */
function resolveSectionHeightStyles(heightKey, sectionTheme) {
    if (!heightKey || heightKey === 'auto') return { wrapperStyle: {}, contentWrapperStyle: {} };
    const heights = sectionTheme?.heights || {};
    // Unknown keys pass through verbatim — lets a section author write a
    // literal CSS value (`'50vh'`, `'400px'`) without registering a preset.
    const resolved = heights[heightKey] ?? heightKey;
    if (resolved === 'fill') {
        return {
            wrapperStyle: { flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' },
            // contentWrapper is itself a flex column so the section component (Card,
            // graph, …) can `flex-1`/`h-full` up to the section height.
            contentWrapperStyle: { flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' },
        };
    }
    return {
        wrapperStyle: { height: resolved, display: 'flex', flexDirection: 'column' },
        contentWrapperStyle: { flex: '1 1 auto', minHeight: 0 },
    };
}

/**
 * Parse element-data JSON string.
 */
function parseElementData(elementData) {
    if (!elementData) return null;
    try {
        return typeof elementData === 'string' ? JSON.parse(elementData) : elementData;
    } catch {
        return null;
    }
}

/**
 * Resolve the element-data value to pass to the dataWrapper.
 * For page-level references (dataSourceId), merge config from DataSourceContext with section display.
 * For inline config, pass through as-is.
 */
function resolveElementData(elementData, dataSources) {
    if (!elementData) return elementData;
    const parsed = parseElementData(elementData);
    if (!parsed?.dataSourceId) return elementData; // inline — pass through

    const ds = dataSources?.[parsed.dataSourceId];
    if (!ds) return elementData; // source not found — pass through (convertOldState will handle)

    // Merge page-level config with section display/data
    return JSON.stringify({
        dataSourceId: parsed.dataSourceId,
        externalSource: ds.externalSource || ds.sourceInfo || {},
        columns: ds.columns || [],
        filters: ds.filters || ds.dataRequest || {},
        display: parsed.display || {},
        data: parsed.data || [],
        join: parsed.join || {sources: {}},
    });
}

export function SectionEdit({ i, value, attributes, siteType, format, onChange, onRemove, moveItem, onCancel, onSave, group }) {
    const isEdit = true;
    const {AuthAPI} = React.useContext(AuthContext) || {};
    const {user, can, pluginActivations} = React.useContext(CMSContext) || {};
    const { pageState, apiLoad, apiUpdate, item, editPageMode } = useContext(PageContext);
    const {theme: fullTheme, UI} = React.useContext(ThemeContext);
    const { dataSources, setDataSource, createDataSource } = useContext(DataSourceContext);
    // Sibling sections on this page, for extension builders that need to know
    // about other components on the page (e.g. "is there a ReportRouteList
    // here") — same array item.sections/draft_sections rebuilds itself from,
    // see PageContext's editPageMode doc comment in pages/edit/index.jsx.
    const siblingSections = item?.[editPageMode ? 'draft_sections' : 'sections'] || [];

    const RegisteredComponents = getRegisteredComponents();
    const component = (RegisteredComponents[get(value, ["element", "element-type"], "lexical")] || RegisteredComponents['lexical']);
    const isDataComponent = Boolean(component?.useDataSource || component?.useDataWrapper);

    // ── Handle from dataWrapper (state-based so updates trigger re-renders) ──
    const dataWrapperRef = useRef(null);
    const [dwHandle, setDwHandle] = useState(null);

    // ── Section-level state (non-data: title, delete modal, etc.) ──
    const [sectionState, setSectionState] = useImmer({
        showDeleteModal: false,
        key: undefined,
        listAllColumns: false
    });
    const {showDeleteModal, key, listAllColumns} = sectionState;
    const setShowDeleteModal = value => setSectionState(draft => {draft.showDeleteModal = value});
    const setListAllColumns = value => setSectionState(draft => {draft.listAllColumns = value});
    const setKey = value => setSectionState(draft => { draft.key = value });

    const theme = getComponentTheme(fullTheme, 'pages.section')
    const {Button, Icon, Switch, NavigableMenu, Permissions, Pill} = UI
    const pageAuthPermissions = getPageAuthPermissions(pageState?.authPermissions);
    const sectionAuthPermissions = getPageAuthPermissions(value?.authPermissions);

    // ── Resolve element-data (merge page-level config if dataSourceId present) ──
    const resolvedElementData = isDataComponent
        ? resolveElementData(value?.['element']?.['element-data'], dataSources)
        : value?.['element']?.['element-data'];

    // Track dataSourceId for menu display
    const elementData = parseElementData(value?.['element']?.['element-data']);
    const dataSourceId = elementData?.dataSourceId || null;

    const updateAttribute = (k, v) => {
        // For data components with page-level source: route config changes to DataSourceContext
        if (k === 'element' && isDataComponent && dataSourceId) {
            const elData = v?.['element-data'];
            if (elData && typeof elData === 'string') {
                try {
                    const parsed = JSON.parse(elData);
                    if ((parsed.externalSource || parsed.sourceInfo) && dataSources?.[dataSourceId]) {
                        // Sync config back to page-level source (deferred)
                        setTimeout(() => setDataSource(dataSourceId, {
                            externalSource: parsed.externalSource || parsed.sourceInfo,
                            columns: parsed.columns || [],
                            filters: parsed.filters || parsed.dataRequest || {},
                            join: parsed?.join || { sources: {} },
                        }), 0);
                        // Slim section element-data to reference + display + data
                        v = { ...v, 'element-data': JSON.stringify({
                            dataSourceId,
                            display: parsed.display || {},
                            data: parsed.data || [],
                        })};
                    }
                } catch { /* not JSON */ }
            }
        }
        if (!isEqual(value, {...value, [k]: v})) {
            onChange({...value, [k]: v})
        }
    }
    // Multi-key sibling of updateAttribute. Two sequential single-key calls both derive their
    // next value from the SAME captured `value`, so the second silently discards the first — which
    // is a real trap for any caller that needs to change a section's element AND one of its own
    // attributes in one action (e.g. the NPMRDS measure pills, which rewrite element-data and the
    // section's auto-composed title together). Additive: nothing existing calls it.
    const updateAttributes = (patch) => {
        const newV = {...value, ...patch}
        if (!isEqual(value, newV)) onChange(newV)
    }
    const updateElementType = (v) => {
        if(!isEqual(value.element['element-type'], v)){
            const newComp = RegisteredComponents[v];
            if(newComp.useDataSource && !dwHandle?.state?.columns && newComp.defaultState){
                const elementData = isJson(value.element['element-data']) ? JSON.parse(value.element['element-data']) : {};
                Object.keys(newComp.defaultState)
                    .filter(newKey => !elementData[newKey])
                    .forEach(newKey => {
                        elementData[newKey] = newComp.defaultState[newKey];
                    })
                updateAttribute('element', {...value.element, 'element-type': v, 'element-data': JSON.stringify(elementData)})
            }else{
                updateAttribute('element', {...value.element, 'element-type': v})
            }
        }
    }

    // ── switchDataSource: replace section's source with a page-level one ──
    const switchDataSource = React.useCallback((newDsId) => {
        const ds = dataSources?.[newDsId];
        if (!ds || !onChange) return;

        const currentDisplay = parseElementData(value?.['element']?.['element-data'])?.display || {};
        const newConfig = {
            dataSourceId: newDsId,
            externalSource: ds.externalSource || ds.sourceInfo || {},
            columns: ds.columns || [],
            filters: ds.filters || ds.dataRequest || {},
            display: currentDisplay,
            data: [],
        };

        // Update dataWrapper's live immer state directly (so the UI updates immediately)
        if (dwHandle?.setState) {
            dwHandle.setState(draft => {
                if (!draft) return;
                draft.externalSource = newConfig.externalSource;
                draft.columns = newConfig.columns;
                draft.filters = newConfig.filters;
                draft.data = [];
            });
        }

        // Also persist to element-data (for next mount / view mode)
        onChange({ ...value, element: { ...value.element, 'element-data': JSON.stringify(newConfig) } });
    }, [dataSources, onChange, value, dwHandle]);

    // ── Menu: read from dataWrapper handle (state-based, triggers re-renders) ──
    const dwAPI = dwHandle?.dwAPI;
    const settingsAPI = dwHandle?.settingsAPI;
    const dataSourceFromRef = dwHandle?.dataSource || {};
    const stateFromRef = dwHandle?.state;

    const TitleEditComp = attributes?.title?.EditComp
    const TitleViewComp = attributes?.title?.ViewComp
    const LevelComp = attributes?.level?.EditComp
    const HelpComp = attributes?.helpText?.EditComp
    const helpTextArray = getHelpTextArray(value, true)
    const onAddHelpText = () => updateAttribute('helpText', [...helpTextArray, {text: ''}]);

    const canEditPageContent = can(['edit-page', 'edit-page-layout'], { authPermissions: pageAuthPermissions });
    const sectionMenuItems = getSectionMenuItems({
        sectionState: { isEdit, value, attributes, i, showDeleteModal, listAllColumns, state: stateFromRef, setSectionState },
        actions: { moveItem, updateAttribute, updateAttributes, updateElementType, onChange, onCancel, onSave, onAddHelpText, setKey, setState: dwHandle?.setState, setShowDeleteModal, setListAllColumns },
        auth: { user, can, pageAuthPermissions, sectionAuthPermissions, canEditPageContent, Permissions, AuthAPI },
        // `sectionArrayStyle`: the BAND's `pages.sectionArray` style name, so the
        // menu offers the Width/Row span/Border/Padding/Shadow maps this band
        // actually renders with (sectionArray.jsx resolves its grid the same way).
        ui:  { Switch, Pill, Icon, TitleEditComp, LevelComp, theme: fullTheme, RegisteredComponents, sectionArrayStyle: group?.theme, groupCollapsible: group?.collapsible, pluginActivations },
        dataSource: dataSourceFromRef,
        dwAPI: dwAPI || {},
        settingsAPI,
        pageDataSources: { dataSources, dataSourceId, switchDataSource },
        siblingSections,
        pageState,
    })
    const canEditSection = can(['edit', 'edit-section'], { authPermissions: sectionAuthPermissions });
    const resolvedControls = typeof component?.controls === 'function'
        ? component.controls(fullTheme)
        : component?.controls;

    // Theme-supplied inline content for this component's header band (e.g. a
    // domain-specific "Quick Controls" row) — same ctx shape sectionMenu
    // extensions receive. try/catch isolates one broken extension from
    // blanking the rest of the header. See sectionHeaderExtensions.js.
    const headerExtensions = getSectionHeaderExtensions(component?.name)
        .flatMap(build => {
            try {
                return build({
                    state: stateFromRef, dwAPI: dwAPI || {}, settingsAPI, isEdit, canEditSection,
                    currentComponent: component, siblingSections,
                    sectionState: { isEdit, value, attributes, i, showDeleteModal, listAllColumns, state: stateFromRef, setSectionState },
                    actions: { moveItem, updateAttribute, updateAttributes, updateElementType, onChange, onCancel, onSave, onAddHelpText, setKey, setState: dwHandle?.setState, setShowDeleteModal, setListAllColumns },
                    auth: { user, can, pageAuthPermissions, sectionAuthPermissions, canEditPageContent, Permissions, AuthAPI },
                    ui: { Switch, Pill, Icon, TitleEditComp, LevelComp, theme: fullTheme, RegisteredComponents },
                    dataSource: dataSourceFromRef,
                    pageDataSources: { dataSources, dataSourceId, switchDataSource },
                    pageState,
                }) || [];
            } catch (e) {
                console.error('sectionHeader extension failed', e);
                return [];
            }
        });

    const { wrapperStyle, contentWrapperStyle } = resolveSectionHeightStyles(value?.['height'], theme);

    // Clean in-page-nav anchor id (Phase 3). Emitted on the section wrapper so the
    // rail can scroll to it; decoupled from title/level. The legacy `#Title` id on
    // the header row below is kept as a back-compat alias.
    // A section with an `anchor` already carries it as its outer element's id (sectionArray.jsx), which the rail
    // then targets: no second id here unless an explicit, different `anchorId` asks for one.
    const anchorId = value?.anchor
        ? (value?.anchorId && value.anchorId !== value.anchor ? value.anchorId : undefined)
        : value?.anchorId || (value?.navLabel ? slugifyAnchor(value.navLabel) : undefined);

    return (
        <div id={anchorId}
             className={`${theme.wrapper}${anchorId ? ' scroll-mt-36' : ''}`}
             style={Object.keys(wrapperStyle).length ? wrapperStyle : undefined}>
            {/* -------------------top line buttons ----------------------*/}
            <div id={`#${value?.title?.replace(/ /g, '_')}`}
                 className={sectionToken(theme, 'editHeaderRow')}>
                <div className={sectionToken(theme, 'editHeaderTitleWrap')}>
                    <TitleViewComp
                        className={sectionTitleClass(theme, fullTheme, value?.['level'])}
                        value={value?.['title']}
                    />
                </div>
                <div className={theme.topBar}>
                    <div className={theme.topBarSpacer}/>
                    <div className={theme.topBarButtonsEdit}>
                        <HelpTextEditPopups
                            helpTextArray={helpTextArray}
                            updateAttribute={updateAttribute}
                            HelpComp={HelpComp}
                            sectionTheme={theme}
                        />
                        <div className={theme.menuPosition} data-dms-edit-chrome="">
                            <NavigableMenu
                                config={sectionMenuItems}
                                title={'Settings'}
                                btnVisibleOnGroupHover={false}
                                defaultOpen={true}
                                preferredPosition={"right"}
                                preventCloseOnClickOutside={true}
                                showBreadcrumbs={true}
                                showTitle={false}
                            />
                        </div>
                    </div>
                </div>
            </div>
            {headerExtensions.length > 0 && (
                <div className={theme.headerExtensionsRow}>
                    {headerExtensions.map((node, idx) => <React.Fragment key={idx}>{node}</React.Fragment>)}
                </div>
            )}
            {/* ------------------- Main Content ----------------------*/}
            <div className={theme.contentWrapper} style={Object.keys(contentWrapperStyle).length ? contentWrapperStyle : undefined}>
                <Component.EditComp
                    ref={dataWrapperRef}
                    value={{...value?.['element'], 'element-data': resolvedElementData}}
                    onChange={(v) => updateAttribute('element', v)}
                    component={component}
                    siteType={siteType}
                    pageFormat={format}
                    compKey={key}
                    onHandle={setDwHandle}
                    sectionId={value?.id}
                    trackingId={value?.trackingId}
                    activeStyle={value?.activeStyle}
                />
            </div>
            {/* ------------------- Delete Modal ----------------------*/}
            <DeleteModal
                title={`Delete Section ${value?.title || ''} ${value?.id}`} open={showDeleteModal}
                prompt={`Are you sure you want to delete this section? All of the section data will be permanently removed
                      from our servers forever. This action cannot be undone.`}
                setOpen={(v) => setShowDeleteModal(v)}
                onDelete={() => {
                    async function deleteItem() {
                        await onRemove(i)
                        setShowDeleteModal(false)
                    }

                    deleteItem()
                }}
            />
        </div>
    )
}

export function SectionView({ i, value, attributes, siteType, format, isActive, editPageMode, onChange, onRemove, moveItem, onEdit, group }) {
    const {AuthAPI} = React.useContext(AuthContext) || {};
    const {user, can = () => {} } = React.useContext(CMSContext) || {};
    const {theme: fullTheme, UI} = React.useContext(ThemeContext);
    const { pageState, apiLoad, apiUpdate, item } = useContext(PageContext);
    const { dataSources } = useContext(DataSourceContext);
    // See SectionEdit's identical siblingSections derivation above.
    const siblingSections = item?.[editPageMode ? 'draft_sections' : 'sections'] || [];

    const {NavigableMenu, Switch, Pill, Icon, Permissions} = UI;
    // `value.activeStyle` selects this section's `pages.section` style, the same field that
    // already selects its component style (graph_new/Card/spreadsheet all read it off the
    // `activeStyle` prop threaded below). One field, several component scopes: each resolves it
    // against its own `styles` list and getComponentTheme falls back to styles[0] on any name it
    // doesn't recognise, so a section naming a style only one scope defines is a no-op in the
    // others. That fallback is what makes this additive — every section that predates a named
    // style, and every site that defines none, keeps styles[0] exactly as before.
    //
    // Site-wide would have been wrong here: a brand wants a bordered card band on a report graph
    // and nothing of the sort on a documentation page, and both are `pages.section`.
    const theme = getComponentTheme(fullTheme, 'pages.section', value?.activeStyle);

    const RegisteredComponents = getRegisteredComponents();
    const component = RegisteredComponents[get(value, ["element", "element-type"], "lexical")];
    const isDataComponent = Boolean(component?.useDataSource || component?.useDataWrapper);

    // ── Handle from dataWrapper ──
    const dataWrapperRef = useRef(null);
    const [dwHandle, setDwHandle] = useState(null);

    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [isRefreshingData, setIsRefreshingData] = useState(false);
    const [hideSection, setHideSection] = useState(false);

    // ── Resolve element-data for page-level refs ──
    const resolvedElementData = isDataComponent
        ? resolveElementData(value?.['element']?.['element-data'], dataSources)
        : value?.['element']?.['element-data'];

    const isEdit = false;
    const refreshDataBtnRef = useRef(null);
    const pageAuthPermissions = getPageAuthPermissions(pageState?.authPermissions);
    const sectionAuthPermissions = getPageAuthPermissions(value?.authPermissions);

    const TitleComp = attributes?.title?.ViewComp || (() => <div>Title component not found.</div>)
    const TitleEditComp = attributes?.title?.EditComp
    const LevelComp = attributes?.level?.EditComp
    const HelpComp = attributes?.helpText?.ViewComp
    const helpTextArray = getHelpTextArray(value, false);
    const helpTextCondition = helpTextArray.some(({text}) => text && !(
        (text?.root?.children?.length === 1 && text?.root?.children?.[0]?.children?.length === 0) ||
        (text?.root?.children?.length === 0)
    ))

    const showHeader = (value?.['title'] || value?.['tags'] || helpTextCondition) && (hideSection ? editPageMode : !hideSection);
    const showEditIcons = editPageMode && typeof onEdit === 'function'

    const updateAttribute = (k, v) => {
        const newV = {...value, [k]: v}
        if (!isEqual(value, newV)) {
            onChange?.(i, newV)
        }
    }
    // Multi-key sibling of updateAttribute. Two sequential single-key calls both derive their
    // next value from the SAME captured `value`, so the second silently discards the first — which
    // is a real trap for any caller that needs to change a section's element AND one of its own
    // attributes in one action (e.g. the NPMRDS measure pills, which rewrite element-data and the
    // section's auto-composed title together). Additive: nothing existing calls it.
    const updateAttributes = (patch) => {
        const newV = {...value, ...patch}
        if (!isEqual(value, newV)) onChange?.(i, newV)
    }
    const updateElementType = (v) => {
        if(!isEqual(value.element['element-type'], v)){
            const newComp = RegisteredComponents[v];
            if(newComp.useDataSource && !dwHandle?.state?.columns && newComp.defaultState){
                const elementData = isJson(value.element['element-data']) ? JSON.parse(value.element['element-data']) : {};
                Object.keys(newComp.defaultState)
                    .filter(newKey => !elementData[newKey])
                    .forEach(newKey => {
                        elementData[newKey] = newComp.defaultState[newKey];
                    })
                updateAttribute('element', {...value.element, 'element-type': v, 'element-data': JSON.stringify(elementData)})
            }else{
                updateAttribute('element', {...value.element, 'element-type': v})
            }
        }
    }

    const element = React.useMemo(() => {
        return (
            <Component.ViewComp
                ref={dataWrapperRef}
                value={{...value?.['element'], 'element-data': resolvedElementData}}
                onChange={(v) => updateAttribute('element', v)}
                siteType={siteType}
                pageFormat={format}
                refreshDataBtnRef={refreshDataBtnRef}
                component={component}
                editPageMode={editPageMode}
                onHandle={setDwHandle}
                sectionId={value?.id}
                trackingId={value?.trackingId}
                activeStyle={value?.activeStyle}
            />
        )
    }, [value, resolvedElementData, hideSection, refreshDataBtnRef, component, value?.element?.['element-type'], value?.activeStyle]);

    // ── Read hideSection from dataWrapper handle ──
    useEffect(() => {
        if(dwHandle?.state?.display?.hideSection && !hideSection){
            setHideSection(true)
        } else if(!dwHandle?.state?.display?.hideSection && hideSection){
            setHideSection(false)
        }
    }, [dwHandle?.state?.display?.hideSection])


    if (!value?.element?.['element-type'] && !value?.element?.['element-data']) return null;

    // ── Section-level VIEW gate ──
    // A section carrying authPermissions is HIDDEN from viewers who don't clear
    // them (e.g. {groups:{public:[]}} = signed-in only — auth-gated CTAs living
    // in their own sections). Sections without authPermissions are untouched
    // (BC), and page-edit mode always shows the section so authors can manage
    // it. Mirrors the page-level authPermissions convention.
    const sectionHasAuth = sectionAuthPermissions && (
        Object.keys(sectionAuthPermissions?.groups || {}).length ||
        Object.keys(sectionAuthPermissions?.users || {}).length
    );
    //
    // `view-page` is accepted alongside `view` because a section's authPermissions are an
    // OVERRIDE merged onto the PATTERN's (siteConfig.jsx's CMSContext `can`), and
    // pattern/page permissions are written in the page vocabulary — `view-page`, `edit-page`,
    // … (page.format.js's page-level `permissionDomain`), which has no `view` in it at all.
    // Checking `['view']` alone therefore could only ever be satisfied by a `*` grant: a
    // pattern granting `{public:['view-page'], AVAIL:['*'], DHSES:['view-page']}` showed a
    // `{groups:{public:[]}}` ("signed-in only") section to AVAIL and hid it from DHSES, even
    // though both are signed in and both can view the page — the documented contract above
    // was not what the code did. A section that needs to exclude an inherited group still
    // does so the documented way, by disabling that grant explicitly (`{GROUP: []}`).
    if (sectionHasAuth && !editPageMode && !can(['view', 'view-page'], { authPermissions: sectionAuthPermissions })) return null;

    // ── Menu from handle ──
    const dwAPI = dwHandle?.dwAPI;
    const settingsAPI = dwHandle?.settingsAPI;
    const dataSourceFromRef = dwHandle?.dataSource || {};
    const stateFromRef = dwHandle?.state;

    const canEditPageContent = can(['edit-page', 'edit-page-layout'], { authPermissions: pageAuthPermissions });
    const sectionMenuItems = getSectionMenuItems({
        sectionState: { isEdit, value, attributes, i, showDeleteModal, state: stateFromRef },
        actions: { onEdit, moveItem, updateAttribute, updateAttributes, updateElementType, onChange, setState: dwHandle?.setState, setShowDeleteModal },
        auth: { user, can, pageAuthPermissions, sectionAuthPermissions, canEditPageContent, Permissions, AuthAPI },
        ui:  { Switch, Pill, Icon, TitleEditComp, LevelComp, refreshDataBtnRef, isRefreshingData, setIsRefreshingData, theme: fullTheme, RegisteredComponents, sectionArrayStyle: group?.theme, groupCollapsible: group?.collapsible },
        dataSource: dataSourceFromRef,
        dwAPI: dwAPI || {},
        settingsAPI,
        siblingSections,
        pageState,
    })

    const resolvedControls = typeof component?.controls === 'function'
        ? component.controls(fullTheme)
        : component?.controls;

    const canEditSection = can(['edit', 'edit-section'], { authPermissions: sectionAuthPermissions });

    // See SectionEdit's identical headerExtensions computation above.
    const headerExtensions = getSectionHeaderExtensions(component?.name)
        .flatMap(build => {
            try {
                return build({
                    state: stateFromRef, dwAPI: dwAPI || {}, settingsAPI, isEdit, canEditSection,
                    currentComponent: component, siblingSections,
                    sectionState: { isEdit, value, attributes, i, showDeleteModal, state: stateFromRef },
                    actions: { onEdit, moveItem, updateAttribute, updateAttributes, updateElementType, onChange, setState: dwHandle?.setState, setShowDeleteModal },
                    auth: { user, can, pageAuthPermissions, sectionAuthPermissions, canEditPageContent, Permissions, AuthAPI },
                    ui: { Switch, Pill, Icon, TitleEditComp, LevelComp, refreshDataBtnRef, isRefreshingData, setIsRefreshingData, theme: fullTheme, RegisteredComponents },
                    dataSource: dataSourceFromRef,
                    pageDataSources: {},
                    pageState,
                }) || [];
            } catch (e) {
                console.error('sectionHeader extension failed', e);
                return [];
            }
        });

    const { wrapperStyle: heightWrapperStyle, contentWrapperStyle: heightContentWrapperStyle } =
        resolveSectionHeightStyles(value?.['height'], theme);

    // In page edit mode, ensure the section is tall enough for its settings
    // handle to be reachable even when the section has no data (empty filter,
    // empty draft, missing source). Theme-driven so sites can tune. Skipped
    // outside edit mode so end-user view stays byte-identical.
    const editMinHeightStyle = (editPageMode && theme?.editMinHeight)
        ? { minHeight: theme.editMinHeight }
        : null;

    // Clean in-page-nav anchor id (Phase 3) — see SectionEdit for rationale.
    const anchorId = value?.anchor
        ? (value?.anchorId && value.anchorId !== value.anchor ? value.anchorId : undefined)
        : value?.anchorId || (value?.navLabel ? slugifyAnchor(value.navLabel) : undefined);

    // Live-resolve a report graph's own section title against whichever real route it's bound
    // to (dynamic-reports-authoring-gaps.md — "Static graph text vs. live route resolution").
    // `theme.resolveReportDisplayText` only exists on sites/themes that define it (transportny);
    // everywhere else this is a no-op and `resolvedTitle === value?.title` unchanged. Safe to call
    // unconditionally even on transportny's own non-report sections: the hook itself no-ops on
    // anything that isn't a `%n`/`%y`-bearing string (a Lexical rich-text title, an already-plain
    // title, etc). `dwHandle.state` is the same parsed element-data graph_new/index.jsx renders
    // from — already tracked here for the `hideSection` read above, no new plumbing.
    const measurePick = dwHandle?.state?.display?._measurePick;
    const resolvedTitle = fullTheme?.resolveReportDisplayText
        ? fullTheme.resolveReportDisplayText(value?.['title'], {
            routeIds: measurePick?.routeIds,
            invert: dwHandle?.state?.display?.comparisonSeries?.combine?.invert,
            pageState,
        })
        : value?.['title'];
    const headerValue = resolvedTitle === value?.['title'] ? value : { ...value, title: resolvedTitle };

    return (
        <div id={anchorId}
             className={`${editPageMode && hideSection && !editPageMode ? theme.wrapperHidden : theme.wrapper}${anchorId ? ' scroll-mt-36' : ''}`}
             style={{ pageBreakInside: 'avoid', ...heightWrapperStyle, ...(editMinHeightStyle || {}) }}>

            {/* -------------------top line buttons ----------------------*/}
            <div className={theme.topBar}>
                <div className={theme.topBarSpacer}/>
                <div className={theme.topBarButtonsView}>
                    <div className={theme.menuPosition} data-dms-edit-chrome="">
                        {(showEditIcons) && (
                            <>
                                {value.hideInView ? (theme.hiddenPill
                                    ? <span className={theme.hiddenPill}><Icon icon={'EyeClosed'} className={theme.hiddenPillIcon} />Hidden from View</span>
                                    : <Pill activeStyle={'orange'} text={'Hidden from View'} />) : null}
                                {group?.collapsible && value.showWhenCollapsed ? <Pill activeStyle={'blue'} text={'Shown When Collapsed'} /> : null}
                                <NavigableMenu
                                    config={sectionMenuItems}
                                    title={'Settings'}
                                    btnVisibleOnGroupHover={true}
                                    preferredPosition={"right"}
                                    showBreadcrumbs={true}
                                    showTitle={false}
                                />
                            </>
                        )}
                    </div>
                </div>
            </div>
            {/* -------------------Section Header ----------------------*/}
            {showHeader ? (
                <ViewSectionHeader
                    value={headerValue}
                    TitleComp={TitleComp}
                    updateAttribute={updateAttribute}
                    helpTextArray={helpTextArray}
                    HelpComp={HelpComp}
                    sectionTheme={theme}
                    headerExtensions={headerExtensions}
                />
            ) : ''
            }
            {/* Independent of showHeader — many AVL Graph sections carry no
                title of their own (the "header + hero-stat" pattern stacks a
                separate title Card above), so gating this on showHeader would
                make extensions unreachable for that common case.
                Skipped when the style pulls them INSIDE the header band
                (`headerExtensionsInline`) — but only when there is actually a
                header band to pull them into, so a titleless graph still gets
                its Quick Controls on the row below rather than losing them. */}
            {headerExtensions.length > 0 && !(theme.headerExtensionsInline && showHeader) && (
                <div className={theme.headerExtensionsRow}>
                    {headerExtensions.map((node, idx) => <React.Fragment key={idx}>{node}</React.Fragment>)}
                </div>
            )}

            <div className={theme.contentWrapper} style={Object.keys(heightContentWrapperStyle).length ? heightContentWrapperStyle : undefined}>
                {element}
            </div>

            <DeleteModal
                title={`Delete Section ${value?.title || ''} ${value?.id}`}
                prompt={`
              Are you sure you want to delete this section?
              All of the section data will be permanently removed
              from our servers forever. This action cannot be undone.
            `}
                open={showDeleteModal}
                setOpen={(v) => setShowDeleteModal(v)}
                onDelete={() => {
                    async function deleteItem() {
                        await onRemove(i)
                        setShowDeleteModal(false)
                    }
                    deleteItem()
                }}
            />
        </div>
    )
}
