import React, {useState, useEffect, useMemo, useRef, useCallback, useContext, useImperativeHandle, forwardRef} from 'react'
import {useNavigate} from "react-router";
import { isEqual } from "lodash-es";
import {useImmer} from "use-immer";
import {CMSContext, ComponentContext, PageContext} from "../../../../context";
import { ThemeContext } from '../../../../../../ui/useTheme';
import { migrateToV2 } from "./migrateToV2";
import { nameToSlug } from "../../../../../../utils/type-utils";
import {useHandleClickOutside, isCalculatedCol} from "./utils/utils";
import { getData, applyCreateDefaults, newItemSeed } from "./getData";
import { createPendingSaves, dateStampsForRow, rawValue, setDateOnValueStamp } from "./utils/liveEditSaves";
import { useDataLoader } from "./useDataLoader";
import { usePageFilterSync } from "./usePageFilterSync";
import { useColumnOptions } from "./useColumnOptions";
import { RUNTIME_FIELDS, RUNTIME_DISPLAY_FIELDS, sourceIsEditable } from "./schema";
import { useDataWrapperAPI } from "./useDataWrapperAPI";
import { useDataSource } from "./useDataSource";
import { usePivotDistinctValues } from "./usePivotDistinctValues";
import { initialState } from "../../section_utils";
import { Attribution } from "./components/Attribution";
import { Pagination } from "./components/Pagination";
import { RenderFilters } from "./components/filters/RenderFilters";
import { ExternalFilters } from "../../ExternalFilters";
import { getExternalEnv } from "../../../../pages/_utils/datasources";

const getCurrDate = () => {
    const options = {
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false
    };
    return new Date().toLocaleDateString(undefined, options);
};


const DOWNLOAD_CHUNK_SIZE = 5000;

// Set-returning functions (e.g. jsonb_array_elements_text) expand each row into
// N rows in the result — one per array element — causing row multiplication.
// Filter these out of the download column list to avoid duplicates.
const isDisaggregatingCol = c => typeof c.name === 'string' && c.name.includes('jsonb_array_elements_text');

// View/Edit/Delete-style Card columns render as action buttons, not data — they carry
// no real attribute to fetch (buildUdaConfig excludes them via the same check), so
// including them here only produces an empty, header-only column in the export.
const isActionCol = c => Boolean(c.actionType);

const excludeFromDownload = c => isDisaggregatingCol(c) || isActionCol(c);

const triggerDownload = async ({state, apiLoad, loadAllColumns, withId, setLoading}) => {
    setLoading(true);
    const [{ default: ExcelJS }, { default: JSZip }] = await Promise.all([
        import('exceljs'),
        import('jszip'),
    ]);
    const needAllCols = loadAllColumns || withId;
    let cols = needAllCols
        ? [
            ...state?.columns,
            ...(state?.externalSource?.columns || []).filter(col => !state?.columns.find(c => c.name === col.name))
          ]
            .filter(c => !excludeFromDownload(c))
            .map(c => ({...c, show: true}))
        : state?.columns?.filter(c => !excludeFromDownload(c));

    if (withId && !cols.some(c => c.name === 'id')) {
        cols = [{ name: 'id', display_name: 'id', show: true, systemCol: true }, ...cols];
    }

    const tmpState = {...state, columns: cols};

    const downloadState = {
        ...tmpState,
        display: { ...tmpState.display, pageSize: DOWNLOAD_CHUNK_SIZE, showTotal: false }
    };

    let allData = [];
    let totalLength = null;
    let page = 0;

    while (true) {
        const { data, length } = await getData({
            state: downloadState,
            apiLoad,
            fullDataLoad: false,
            currentPage: page,
        });
        if (totalLength === null) totalLength = length;
        const pageData = (data || []).filter(r => !r.totalRow);
        if (!pageData.length) break;
        allData = allData.concat(pageData);
        if (allData.length >= totalLength) break;
        page++;
    }

    const visibleCols = tmpState?.columns.filter(({show}) => show);

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Sheet1');

    worksheet.columns = visibleCols.map(({name, display_name, customName}) => ({
        header: customName || display_name || name,
        key: name,
    }));

    allData.forEach(rowData => {
        const row = {};
        visibleCols.forEach(({name}) => {
            const val = rowData[name];
            row[name] = !Array.isArray(val) && typeof val === 'object' && val !== null ? JSON.stringify(val) : val;
        });
        worksheet.addRow(row);
    });

    const hasSystemCol = visibleCols.some(c => c.systemCol);

    if (hasSystemCol) {
        worksheet.eachRow(row => {
            row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
                cell.protection = { locked: visibleCols[colNumber - 1]?.systemCol === true };
            });
        });
        // protect() with no password so ExcelJS emits <sheetProtection sheet="1"/>
        // without the SHA-512 hash that LibreOffice/Google Sheets don't honour.
        // We then inject the legacy OOXML XOR hash for "0000" via JSZip post-processing.
        await worksheet.protect('');
    }

    const filterStr = Object.keys(state?.filters?.groups || {}).length ? JSON.stringify(state?.filters) : '';
    const fileName = `${state?.externalSource.view_name} - ${filterStr} - ${getCurrDate()}`;

    let buffer = await workbook.xlsx.writeBuffer();

    if (hasSystemCol) {
        const zip = await JSZip.loadAsync(buffer);
        const sheetXml = await zip.file('xl/worksheets/sheet1.xml').async('string');
        // CC6F is the legacy OOXML XOR hash for the password "0000"
        zip.file('xl/worksheets/sheet1.xml',
            sheetXml.replace('<sheetProtection sheet="1"/>', '<sheetProtection sheet="1" password="CC6F"/>'));
        buffer = await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
    }

    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${fileName}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);

    setLoading(false);
}
const RenderDownload = ({state, apiLoad, cms_context}) => {
    const {UI} = useContext(ThemeContext);
    const {Icon} = UI;
    const [open, setOpen] = React.useState(false);
    const [loading, setLoading] = React.useState(false);
    const menuRef = useRef(null);
    const menuBtnId = loading ? `loading` : `download-btn`;
    const icon = loading ? 'LoadingHourGlass' : 'Download';
    const isGrouping = state?.columns?.some(c => c.group);
    useHandleClickOutside(menuRef, menuBtnId, () => setOpen(false));

    if(!state?.display?.allowDownload) return;
    return (
        <div className={'pr-8'}>
            <div className={'relative flex flex-col print:hidden'}>
                <div className={'w-fit p-2 border rounded-full '}>
                    <Icon id={menuBtnId}
                          icon={icon}
                          className={`text-slate-400 hover:text-blue-500 size-4 ${loading ? 'hover:cursor-wait' : 'hover:cursor-pointer'} transition ease-in-out duration-200`}
                          onClick={() => {!loading && setOpen(!open)}}
                          title={loading ? 'Processing...' : 'Excel Download'} />
                </div>
                <div ref={menuRef} className={open ? 'absolute right-0 mt-4 p-0.5 text-xs text-nowrap select-none bg-white shadow-lg rounded-md z-[10]' : 'hidden'}>
                    <div className={`px-1 py-0.5 hover:bg-blue-50 ${loading ? 'hover:cursor-wait' : 'hover:cursor-pointer'} rounded-md`} onClick={() => {
                        setOpen(false);
                        return triggerDownload({state, apiLoad, loading, setLoading});
                    }}>Visible Columns</div>
                    {
                        isGrouping ? null : (
                            <>
                                <div className={`px-1 py-0.5 hover:bg-blue-50 ${loading ? 'hover:cursor-wait' : 'hover:cursor-pointer'} rounded-md`} onClick={() => {
                                    setOpen(false);
                                    return triggerDownload({state, apiLoad, loading, setLoading, loadAllColumns: true})
                                }}>All Columns</div>
                                <div className={`px-1 py-0.5 hover:bg-blue-50 ${loading ? 'hover:cursor-wait' : 'hover:cursor-pointer'} rounded-md`} onClick={() => {
                                    setOpen(false);
                                    return triggerDownload({state, apiLoad, loading, setLoading, withId: true})
                                }}>All Columns + ID</div>
                            </>
                        )
                    }
                </div>
            </div>
        </div>
    )
}


const Edit = forwardRef((props, ref) => {
    let {cms_context, value, onChange, component, siteType, pageFormat, onHandle, sectionId, trackingId, activeStyle} = props
    const isEdit = Boolean(onChange);
    const { UI, theme: fullTheme } = useContext(ThemeContext)
    const _pageCtx = useContext(PageContext) || {};
    const _cmsCtx = useContext(cms_context || CMSContext) || {};
    // apiLoad/apiUpdate normally arrive via PageContext (page pattern). When
    // DataWrapper is mounted from a non-page pattern (e.g. the datasets
    // pattern's table admin page), fall back to the cms_context which the
    // hosting pattern can populate.
    const apiLoad = _pageCtx.apiLoad || _cmsCtx.apiLoad;
    const apiUpdate = _pageCtx.apiUpdate || _cmsCtx.apiUpdate;
    const {datasources} = _cmsCtx;
    const pgEnv = getExternalEnv(datasources);
    const {Icon} = UI;
    const { pageState: editPageState } = _pageCtx;

    // ── DataWrapper owns its own state ──
    const [state, setState] = useImmer(migrateToV2(value || '', initialState(component?.defaultState), component?.name, component?.type));
    const [newItem, setNewItem] = useState({})
    const isValidState = Boolean(state?.externalSource?.source_id || state?.externalSource?.isDms);
    const Comp = useMemo(() => component.EditComp, [component]);

    // ── Hooks that operate on state ──
    const { loading, fetching, currentPage, onPageChange, outputSourceInfo } = useDataLoader({
        state, setState, apiLoad, component, isEditMode: true, sectionId, trackingId,
    });

    useEffect(() => {
        if (outputSourceInfo && outputSourceInfo !== state?.outputSourceInfo) {
            setState(draft => { if (draft) draft.outputSourceInfo = outputSourceInfo; });
        }
    }, [outputSourceInfo]);

    usePageFilterSync({ state, setState, sectionId, trackingId });

    // ── Sync newItem from page params for columns with usePageParams ──
    useEffect(() => {
        const pageParamColumns = (state?.columns || []).filter(c => c.usePageParams && c.pageParamKey);
        if (!pageParamColumns.length) return;
        const pageFilters = (editPageState?.filters || []).reduce(
            (acc, curr) => ({ ...acc, [curr.searchKey]: curr.values }), {}
        );
        const updates = {};
        pageParamColumns.forEach(col => {
            const paramValues = pageFilters[col.pageParamKey];
            if (paramValues !== undefined) {
                const v = Array.isArray(paramValues) ? paramValues[0] : paramValues;
                // Re-sync when newItem doesn't already carry the value — addItem() clears
                // newItem, and without the newItem dep the NEXT add in the same session
                // would save without the pre-filled fields. The equality guard keeps the
                // set-inside-effect from looping (identical updates are skipped).
                if (newItem?.[col.name] !== v) updates[col.name] = v;
            }
        });
        if (Object.keys(updates).length) {
            setNewItem(prev => ({ ...prev, ...updates }));
        }
    }, [editPageState?.filters, state?.columns, newItem]);

    useColumnOptions({ state, setState, apiLoad, component, pgEnv, enabled: !!cms_context, sectionId, trackingId });

    usePivotDistinctValues({ state, setState, apiLoad, sectionId, trackingId });

    // ── useDataSource + dwAPI (owned by dataWrapper) ──
    const dataSourceInfo = useDataSource({ state, setState });
    const dwAPI = useDataWrapperAPI({ state, setState });

    // ── Comparison-series dynamic binding: reconcile the synthetic column ──
    // The master toggle / series-key commit fire reconcile from the menu, but a
    // dynamic "comparison_series" subscriber can be enabled (Actions menu) or resolve
    // its config (usePageFilterSync) AFTER the master is already on — orderings the
    // menu reconcile misses. Re-reconcile when either the subscriber's enabled flag or
    // config's presence flips (booleans, so no per-keystroke churn). reconcile is
    // idempotent → immer no-ops when the column is already correct.
    const csSubEnabled = (state?.display?._functions?.subscribers || []).some(
        s => s.functionId === 'comparison_series' && s.enabled
    );
    const csConfigPresent = state?.comparisonSeries?.config !== undefined;
    useEffect(() => {
        dwAPI.reconcileComparisonSeriesColumn();
    }, [csSubEnabled, csConfigPresent, state?.comparisonSeries?.enabled]);

    // ── Backfill externalSource.type if missing (older sections lack it) ──
    useEffect(() => {
        if (state?.externalSource?.name && !state?.externalSource?.type) {
            const derived = nameToSlug(state.externalSource.name);
            if (derived) {
                setState(draft => { draft.externalSource.type = derived; });
            }
        }
    }, [state?.externalSource?.name, state?.externalSource?.type]);

    // ── Save effect ──
    useEffect(() => {
        if (!isEdit) return;
        const toSave = {
            externalSource: state.externalSource,
            columns: state.columns || [],
            filters: state.filters || { op: 'AND', groups: [] },
            display: { ...(state.display || {}) },
            data: state.data || [],
            join: state.join || { sources: {} },
        };
        if (state.dataSourceId) toSave.dataSourceId = state.dataSourceId;
        if (state.pivot?.enabled) {
            const { distinctValues: _dv, distinctValuesByColumn: _dvbc, ...pivotConfig } = state.pivot;
            toSave.pivot = pivotConfig;
        }
        // Persist comparison-series config when present, or the save effect round-trips
        // a stripped state and the master toggle silently reverts (same trap as join).
        if (state.comparisonSeries) toSave.comparisonSeries = state.comparisonSeries;
        RUNTIME_DISPLAY_FIELDS.forEach(f => delete toSave.display[f]);
        const serialized = JSON.stringify(toSave);
        if (isEqual(value, serialized)) return;

        // if (serialized === prevSerializedRef.current) return;
        // prevSerializedRef.current = serialized;
        onChange(serialized);
    }, [state])

    // ── Expose internals to section ──
    const resolvedControls = typeof component?.controls === 'function'
        ? component.controls(fullTheme) : component?.controls;

    const editStateRef = useRef(state);
    editStateRef.current = state;
    // const prevSerializedRef = useRef(null);

    const handle = useMemo(() => ({
        dwAPI, dataSource: dataSourceInfo,
        get state() { return editStateRef.current; },
        setState,
    }), [dwAPI, dataSourceInfo, setState]);

    useImperativeHandle(ref, () => handle, [handle]);
    useEffect(() => { onHandle?.(handle); }, [handle]);

    // ── CRUD ──
    const groupByColumnsLength = useMemo(() => state?.columns?.filter(({group}) => group).length, [state?.columns]);

    const updateItem = (value, attribute, d) => {
        if(!sourceIsEditable(state?.externalSource) || !apiUpdate || groupByColumnsLength) return;
        const sourceType = state?.externalSource?.type || (state?.externalSource?.name ? nameToSlug(state.externalSource.name) : undefined);
        const dataFormat = state?.externalSource?.view_id && sourceType
            ? {...state?.externalSource, type: `${sourceType}|${state?.externalSource.view_id}:data`}
            : state?.externalSource;
        if(attribute?.name){
            // setDateOnValue (opt-in): stamp a companion date field when this column is live-edited
            // into `values`, keep the first date when it moves between them, clear it otherwise.
            // Enables e.g. a status pill recording `resolved_date` when status flips to Resolved/Closed.
            const sdov = attribute.setDateOnValue;
            const oldRow = state?.data?.find(r => r.id === d.id);
            const stamp = setDateOnValueStamp(sdov, rawValue(oldRow?.[attribute.name]), value, rawValue(oldRow?.[sdov?.field]));
            setState(draft => {
                const idx = draft.data.findIndex(draftD => draftD.id === d.id);
                if(idx !== -1){
                    draft.data[idx] = {...(draft.data[idx] || {}), ...d, [attribute.name]: value, ...(stamp || {})}
                }
            })
            const dataToUpdateDB = state?.columns.filter(c => !(c.serverFn && c.joinKey) && c.editable !== false)
                .reduce((acc, col) => {
                    acc[col.name] = d[col.name]?.originalValue || d[col.name];
                    return acc;
                }, {id: d.id})
            return apiUpdate({data: {...dataToUpdateDB, [attribute.name]: value, ...(stamp || {})},  config: {format: dataFormat}})
        }else{
            const dataToUpdateState = Array.isArray(d) ? d : [d];
            const dataToUpdateDB = dataToUpdateState?.map(row => {
                return state?.columns.filter(c => !(c.serverFn && c.joinKey) && c.editable !== false)
                    .reduce((acc, col) => {
                        acc[col.name] = row[col.name]?.originalValue || row[col.name];
                        return acc;
                    }, {id: row.id})
            })

            setState(draft => {
                dataToUpdateState?.forEach(dtu => {
                    const i = draft.data.findIndex(dI => dI.id === dtu.id);
                    if(i === -1) return;

                    Object.keys(dtu).forEach(col => {
                        draft.data[i][col] = dtu[col];
                    })
                });
            });

            return Promise.all(dataToUpdateDB.map(dtu => apiUpdate({data: dtu, config: {format: dataFormat}})));
        }
    }

    const addItem = async (patch) => {
        if(!sourceIsEditable(state?.externalSource) || !apiUpdate || groupByColumnsLength) return;
        const sourceType = state?.externalSource?.type || (state?.externalSource?.name ? nameToSlug(state.externalSource.name) : undefined);
        // create-time column defaults: `defaultValue` (static) + `defaultFn` (dynamic:
        // today/now/user) + `autoNumber` — see applyCreateDefaults in getData.js
        const seed = newItemSeed({ newItem, patch, reorderBy: state?.display?.reorderBy, rows: state?.data });
        const data = await applyCreateDefaults({ columns: state?.columns, newItem: seed, apiLoad, externalSource: state?.externalSource, user: _cmsCtx.user });
        const res = await apiUpdate({data, config: {format: {...state?.externalSource, type: `${sourceType}|${state?.externalSource.view_id}:data`}}});

        if(res?.id){
            setState(draft => {
                draft.data.push({...data, id: res.id})
            })
        }

        setNewItem({})
        return res;
    }

    const removeItem = item => {
        if(!sourceIsEditable(state?.externalSource) || groupByColumnsLength) return;
        const sourceType = state?.externalSource?.type || (state?.externalSource?.name ? nameToSlug(state.externalSource.name) : undefined);
        const dataFormat = state?.externalSource?.view_id && sourceType
            ? {...state?.externalSource, type: `${sourceType}|${state?.externalSource.view_id}:data`}
            : state?.externalSource;
        setState(draft => {
            draft.data = draft.data.filter(d => d.id !== item.id);
        })
        return apiUpdate({data: item, config: {format: dataFormat}, requestType: 'delete'})
    }

    const componentProps = useMemo(() => {
        return component?.usesItemMutationProps ? {
            newItem, setNewItem,
            updateItem, removeItem, addItem,
            currentPage, infiniteScrollFetchData: onPageChange,
            allowEdit: sourceIsEditable(state?.externalSource) && !groupByColumnsLength
        } : {}
    }, [component?.usesItemMutationProps, newItem, setNewItem, updateItem, removeItem, addItem, currentPage, onPageChange, state?.externalSource?.isDms, state?.externalSource?.isEditable, groupByColumnsLength])

    return (
        <ComponentContext.Provider value={{state, setState, apiLoad, apiUpdate, controls: resolvedControls,
            isActive: true, activeStyle, sectionId, trackingId}}>
            <RenderFilters isEdit={true} defaultOpen={true} />
            <ExternalFilters defaultOpen={true} />
            {/* data-dms-loading: the page's loading contract. The PDF exporter waits until no element carries it. */}
            <div className={'w-full h-full flex flex-col'} data-dms-loading={fetching || undefined}>
                <div className={'w-full flex items-center place-content-end'}>
                    {loading ? <Icon id={'loading'}
                                     icon={'LoadingHourGlass'}
                                     className={`absolute text-slate-400 hover:text-blue-500 size-4 transition ease-in-out duration-200`} /> :
                        state?.display?.invalidState ? <span className={'text-red-500'}>{state?.display?.invalidState}</span> : null
                    }
                    <RenderDownload state={state} apiLoad={apiLoad} cms_context={cms_context}/>
                </div>
                <Comp isEdit={isEdit}
                      cms_context={cms_context}
                  {...componentProps}
                />
                <div>
                    <Pagination currentPage={currentPage} setCurrentPage={async i => {
                        return await onPageChange(i);
                    }} showPagination={component.showPagination}/>
                    {state?.display?.showAttribution ? <Attribution/> : null}
                </div>
            </div>
        </ComponentContext.Provider>
    )
})

const View = forwardRef(({cms_context, value, onChange, component, editPageMode, onHandle, sectionId, trackingId, activeStyle}, ref) => {
    const isEdit = false;
    const navigate = useNavigate();
    const _pageCtx = useContext(PageContext) || {};
    const _cmsCtx = useContext(cms_context || CMSContext) || {};
    // Same cms_context fallback as Edit — see comment there.
    const apiLoad = _pageCtx.apiLoad || _cmsCtx.apiLoad;
    const apiUpdate = _pageCtx.apiUpdate || _cmsCtx.apiUpdate;
    const {datasources, baseUrl} = _cmsCtx;
    const pgEnv = getExternalEnv(datasources);
    const { UI, theme: fullTheme } = useContext(ThemeContext)
    const {Icon} = UI;
    const { pageState: viewPageState } = _pageCtx;

    // ── DataWrapper owns its own state ──
    const [state, setState] = useImmer(migrateToV2(value || '', initialState(component?.defaultState), component?.name, component?.type));

    const [newItem, setNewItem] = useState({})
    // the stored rows, for a save's old values (updateItem's deps don't include state.data)
    const rowsRef = useRef(state?.data);
    rowsRef.current = state?.data;
    const apiUpdateRef = useRef(apiUpdate);
    apiUpdateRef.current = apiUpdate;
    const pendingSavesRef = useRef(null);
    if (!pendingSavesRef.current) {
        pendingSavesRef.current = createPendingSaves({
            delay: 500,
            send: (data, format) => apiUpdateRef.current({data, config: {format}}),
        });
    }
    const groupByColumnsLength = useMemo(() => state?.columns?.filter(({group}) => group).length, [state?.columns]);
    const isValidState = Boolean(state?.externalSource?.source_id || state?.externalSource?.isDms);
    const Comp = useMemo(() => state?.display?.hideSection && !editPageMode ? () => <></> : component.ViewComp, [component, state?.display?.hideSection]);
    const setReadyToLoad = useCallback(() => setState(draft => {if (!draft) return; if (!draft.display) draft.display = {}; draft.display.readyToLoad = true}), [setState]);
    const allowEdit = groupByColumnsLength ? false : sourceIsEditable(state?.externalSource) && state?.display?.allowEditInView && Boolean(apiUpdate);

    // Send pending live edits on unmount, so leaving the page right after an edit doesn't drop it
    useEffect(() => () => pendingSavesRef.current.flushAll(), []);

    // Sync when value changes (route change, external edit)
    useEffect(() => {
        const newState = migrateToV2(value, initialState(component?.defaultState), component?.name, component?.type)
        if (newState) {
            setState(newState)
        }
    }, [value]);

    // ── Hooks ──
    const { loading, fetching, currentPage, onPageChange, outputSourceInfo } = useDataLoader({
        state, setState, apiLoad, component, sectionId, trackingId,
    });

    useEffect(() => {
        if (outputSourceInfo && outputSourceInfo !== state?.outputSourceInfo) {
            setState(draft => { if (draft) draft.outputSourceInfo = outputSourceInfo; });
        }
    }, [outputSourceInfo]);

    usePageFilterSync({ state, setState, setReadyOnChange: true, sectionId, trackingId });

    // ── downloadOnParam: an EXTERNAL control triggers this section's download ──
    // A button living outside the section — e.g. a lexical button with
    // actionType 'setParam' writing an ACTION page param, or a link setting a
    // registered URL variable — flips the param; this section watches it, fires
    // the same triggerDownload the in-section icon uses (visible columns), and
    // clears the param first so the click can repeat.
    const downloadParam = state?.display?.downloadOnParam;
    const { updatePageStateFilters: viewUpdatePageStateFilters, clearActionParam: viewClearActionParam } = _pageCtx;
    const downloadBusyRef = useRef(false);
    useEffect(() => {
        if (!downloadParam || !apiLoad) return;
        const pf = (viewPageState?.filters || []).find(f => f.searchKey === downloadParam);
        const vals = pf?.values;
        const on = Array.isArray(vals)
            ? vals.some(v => v != null && String(v).length)
            : (vals != null && String(vals).length > 0);
        if (!on || downloadBusyRef.current) return;
        downloadBusyRef.current = true;
        if (pf?.type === 'action' && viewClearActionParam) {
            viewClearActionParam(downloadParam);
        } else if (viewUpdatePageStateFilters) {
            const remaining = (viewPageState?.filters || [])
                .filter(f => f.searchKey !== downloadParam)
                .map(f => ({ searchKey: f.searchKey, values: f.values }));
            viewUpdatePageStateFilters(remaining, { [downloadParam]: true });
        }
        triggerDownload({ state: viewStateRef.current, apiLoad, setLoading: () => {} })
            .finally(() => { downloadBusyRef.current = false; });
    }, [viewPageState?.filters, downloadParam, viewUpdatePageStateFilters, viewClearActionParam, apiLoad]);

    // ── Sync newItem from page params for columns with usePageParams ──
    useEffect(() => {
        const pageParamColumns = (state?.columns || []).filter(c => c.usePageParams && c.pageParamKey);
        if (!pageParamColumns.length) return;
        const pageFilters = (viewPageState?.filters || []).reduce(
            (acc, curr) => ({ ...acc, [curr.searchKey]: curr.values }), {}
        );
        const updates = {};
        pageParamColumns.forEach(col => {
            const paramValues = pageFilters[col.pageParamKey];
            if (paramValues !== undefined) {
                const v = Array.isArray(paramValues) ? paramValues[0] : paramValues;
                // Re-sync when newItem doesn't already carry the value — addItem() clears
                // newItem, and without the newItem dep the NEXT add in the same session
                // would save without the pre-filled fields. The equality guard keeps the
                // set-inside-effect from looping (identical updates are skipped).
                if (newItem?.[col.name] !== v) updates[col.name] = v;
            }
        });
        if (Object.keys(updates).length) {
            setNewItem(prev => ({ ...prev, ...updates }));
        }
    }, [viewPageState?.filters, state?.columns, newItem]);

    useColumnOptions({
        state, setState, apiLoad, component, pgEnv,
        enabled: allowEdit || state?.display?.allowAdddNew || state?.columns?.some(c => c.allowEditInView && c.mapped_options),
        sectionId, trackingId,
    });

    usePivotDistinctValues({ state, setState, apiLoad, sectionId, trackingId });

    // ── useDataSource + dwAPI (owned by dataWrapper) ──
    // View fetches only its bound source(s): the source catalogue is for the edit-mode pickers
    // (datawrapper-view-bound-source-only.md)
    const dataSourceInfo = useDataSource({ state, setState, loadCatalogue: false });
    const dwAPI = useDataWrapperAPI({ state, setState });

    const resolvedControls = typeof component?.controls === 'function'
        ? component.controls(fullTheme) : component?.controls;

    // ── Expose internals to section ──
    const viewStateRef = useRef(state);
    viewStateRef.current = state;

    const handle = useMemo(() => ({
        dwAPI, dataSource: dataSourceInfo,
        get state() { return viewStateRef.current; },
        setState,
    }), [dwAPI, dataSourceInfo, setState]);

    useImperativeHandle(ref, () => handle, [handle]);
    useEffect(() => { onHandle?.(handle); }, [handle]);

    // ── CRUD ──
    // Only actually-writable source fields belong in a row update: a column whose
    // `name` is a SQL expression (whitespace in the name), or that is a calc/static/
    // formula/selectOnly cell, can never be a source field — including them wrote the
    // whole SELECT expression string into the row's data JSONB as a key on every
    // liveEdit pick / form save (server-side jsonb merge; keys are unremovable via
    // the public API). See planning/tasks/current/datawrapper-liveedit-writes-expression-columns.md
    const editableColumns = useMemo(() => state?.columns?.filter(c =>
        !(c.serverFn && c.joinKey) && c.editable !== false
        && !c.selectOnly
        && c.origin !== 'calculated-column' && c.origin !== 'static'
        && c.type !== 'calculated' && c.type !== 'formula'
        && !/\s/.test(c.name || '')
    ), [state?.columns])
    const updateItem = useCallback((value, attribute, d) => {
        if(!sourceIsEditable(state?.externalSource) || !apiUpdate || groupByColumnsLength) return;
        const sourceType = state?.externalSource?.type || (state?.externalSource?.name ? nameToSlug(state.externalSource.name) : undefined);
        const dataFormat = state?.externalSource?.view_id && sourceType
            ? {...state?.externalSource, type: `${sourceType}|${state?.externalSource.view_id}:data`}
            : state?.externalSource;
        if(attribute?.name){
            // Live edit: update local state immediately; the save waits 500 ms for more edits to
            // the same row, which merge into it. Pending saves are kept per row, so an edit to
            // another row never cancels this one. Resolves when this row's save lands.
            const oldRow = rowsRef.current?.find(r => r.id === d.id);
            const sdov = attribute.setDateOnValue;
            const stamp = setDateOnValueStamp(sdov, rawValue(oldRow?.[attribute.name]), value, rawValue(oldRow?.[sdov?.field]));
            setState(draft => {
                const idx = draft.data.findIndex(draftD => draftD.id === d.id);
                if(idx !== -1){
                    draft.data[idx] = {...(draft.data[idx] || {}), ...d, [attribute.name]: value, ...(stamp || {})}
                }
            })
            const dataToUpdateDB = editableColumns.reduce((acc, col) => {
                    acc[col.name] = d[col.name]?.originalValue || d[col.name];
                    return acc;
                }, {})
            // only the fields this edit carries: an undefined key would overwrite a field merged
            // from an earlier edit to the row
            const patch = Object.fromEntries(Object.entries(dataToUpdateDB).filter(([, v]) => v !== undefined));
            return pendingSavesRef.current.queue(d.id, {...patch, [attribute.name]: value, ...(stamp || {})}, dataFormat);
        }else{
            // Bulk/form save: send immediately
            const dataToUpdateState = Array.isArray(d) ? d : [d];
            // setDateOnValue: a changed column stamps (or clears) its date field
            const stamps = dataToUpdateState.map(row => dateStampsForRow(editableColumns, rowsRef.current?.find(r => r.id === row.id), row));
            const dataToUpdateDB = dataToUpdateState?.map((row, rowIdx) => {
                return {...editableColumns.reduce((acc, col) => {
                        acc[col.name] = row[col.name]?.originalValue || row[col.name];
                        return acc;
                    }, {id: row.id}), ...stamps[rowIdx]}
            })

            setState(draft => {
                dataToUpdateState?.forEach((dtu, rowIdx) => {
                    const i = draft.data.findIndex(dI => dI.id === dtu.id);
                    if(i === -1) return;

                    Object.keys(dtu).forEach(col => {
                        draft.data[i][col] = dtu[col];
                    })
                    Object.assign(draft.data[i], stamps[rowIdx]);
                });
            });

            return Promise.all(dataToUpdateDB.map(dtu => apiUpdate({data: dtu, config: {format: dataFormat}})));
        }
    }, [state?.externalSource?.isDms, state?.externalSource?.isEditable, editableColumns, groupByColumnsLength, setState, apiUpdate])

    const addItem = useCallback(async (patch) => {
        if(!sourceIsEditable(state?.externalSource) || !apiUpdate || groupByColumnsLength) return;
        const {allowAdddNew, addNewBehaviour, navigateUrlOnAdd} = state?.display || {};
        const sourceType = state?.externalSource?.type || (state?.externalSource?.name ? nameToSlug(state.externalSource.name) : undefined);
        const config = {format: {...state?.externalSource, type: `${sourceType}|${state?.externalSource?.view_id}:data`}}

        const emptyRowMode = state?.display?.emptyRowMode;
        if(allowAdddNew || emptyRowMode === 'inline_add'){
            // create-time column defaults: `defaultValue` (static) + `defaultFn` (dynamic:
            // today/now/user) + `autoNumber` — see applyCreateDefaults in getData.js
            const seed = newItemSeed({ newItem, patch, reorderBy: state?.display?.reorderBy, rows: state?.data });
            const data = await applyCreateDefaults({ columns: state?.columns, newItem: seed, apiLoad, externalSource: state?.externalSource, user: _cmsCtx.user });
            const res = await apiUpdate({data, config});
            const effectiveBehaviour = addNewBehaviour || (emptyRowMode === 'inline_add' ? 'append' : '');

            if(res?.id && effectiveBehaviour === 'append'){
                setState(draft => {
                    draft.data.push({...data, id: res.id})
                })
            }else if(res?.id && effectiveBehaviour === 'navigate' && navigateUrlOnAdd){
                navigate(`${baseUrl}${navigateUrlOnAdd}${res.id}`)
            }

            setNewItem({})
            return res;
        }
    }, [state?.externalSource, state?.columns, state?.data, apiLoad, apiUpdate, setState, groupByColumnsLength, state?.display, newItem, baseUrl, _cmsCtx.user])

    const removeItem = useCallback(item => {
        if (!sourceIsEditable(state?.externalSource) || !apiUpdate || groupByColumnsLength) return;
        const sourceType = state?.externalSource?.type || (state?.externalSource?.name ? nameToSlug(state.externalSource.name) : undefined);
        const dataFormat = state?.externalSource?.view_id && sourceType
            ? {...state?.externalSource, type: `${sourceType}|${state?.externalSource.view_id}:data`}
            : state?.externalSource;
        setState(draft => {
            const idx = draft.data.findIndex(d => d.id === item.id);
            if (idx !== -1) draft.data.splice(idx, 1);
        });

        return apiUpdate({data: item, config: { format: dataFormat }, requestType: "delete"});
    }, [state?.externalSource, apiUpdate, groupByColumnsLength, setState]);

    // ── Hide section logic ──
    useEffect(() => {
        if (!state?.display || !state?.data) return;
        if(!state.display.hideIfNull || state.display.allowEditInView){
            setState(draft => {
                if (!draft) return;
                if (!draft.display) draft.display = {};
                draft.display.hideSection = false;
            })
        }else{
            const hide = (state?.data || []).length === 0 ||
              (state?.data || []).every(row =>
                (state?.columns || []).filter(({ show }) => show)
                        .every(col => {
                            const value = row[col.normalName || col.name];
                            const isLexical = typeof value === 'object' && Boolean(value?.root)
                            const isLexicalBlank = isLexical && (value?.root?.children?.length === 0 || value?.root?.children?.[0]?.children?.length === 0)

                            return !col.allowEditInView && (value === null || value === undefined || value === "" || isLexicalBlank);
                        })
                );
            setState(draft => {
                if (!draft) return;
                if (!draft.display) draft.display = {};
                draft.display.hideSection = hide;
            })
        }
    }, [state?.data, state?.display?.hideIfNull])

    const componentProps = useMemo(() => {
        return component?.usesItemMutationProps ? {
            newItem, setNewItem,
            updateItem, removeItem, addItem,
            currentPage, infiniteScrollFetchData: onPageChange,
            allowEdit
        } : {}
    }, [component?.usesItemMutationProps, allowEdit, newItem, setNewItem, updateItem, removeItem, addItem, currentPage, onPageChange])

    return (
        <ComponentContext.Provider value={{state, setState, apiLoad, apiUpdate, controls: resolvedControls, activeStyle, sectionId, trackingId}}>
            <RenderFilters isEdit={false} defaultOpen={true} />
            <ExternalFilters defaultOpen={true} />
            {/* data-dms-loading: the page's loading contract. The PDF exporter waits until no element carries it. */}
            <div className={'w-full h-full'} data-dms-loading={fetching || undefined}>
                <div className={'w-full h-full flex flex-col'}>
                    <div className={'w-full flex items-center place-content-end'}>
                        {loading ?  <Icon id={'loading'}
                                          icon={'LoadingHourGlass'}
                                          className={`absolute text-slate-400 hover:text-blue-500 size-4 transition ease-in-out duration-200`} /> : null}
                        <RenderDownload state={state} apiLoad={apiLoad} cms_context={cms_context}/>
                    </div>
                    <Comp isEdit={isEdit}
                          cms_context={cms_context}
                          {...componentProps}
                    />
                    <div>
                        <Pagination currentPage={currentPage} setCurrentPage={async i => {
                            return await onPageChange(i);
                        }} setReadyToLoad={setReadyToLoad} showPagination={component.showPagination}/>
                        {state?.display?.showAttribution ? <Attribution/> : null}
                    </div>
                </div>
            </div>
        </ComponentContext.Provider>
    )
})

export default {
    EditComp: Edit,
    ViewComp: View,
    getData
}
