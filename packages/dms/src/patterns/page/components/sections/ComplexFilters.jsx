import React, {useContext, useEffect, useMemo, useRef, useState} from "react";
import {useImmer} from "use-immer";
import {isEqual, uniqWith} from "lodash-es";
import {ThemeContext, getComponentTheme} from "../../../../ui/useTheme";
import {PageContext, ComponentContext} from "../../context";
import {getColumnLabel, isEqualColumns} from "./controls_utils";
import {ConditionValueInput} from "./ConditionValueInput";
import {filterConditionColumns} from "./components/dataWrapper/components/filters/utils";
import { calculateIsJoinPresent } from "./components/dataWrapper/utils/joinUtils";
import { isTimeColumnType } from "./components/dataWrapper/utils/timeFilter";
import { complexFiltersTheme } from "./ComplexFilters.theme";

const complexFilterStructure = {
    op: "AND",
    groups: [
        {
            op: 'OR',
            groups: [
                { col: "status", op: "filter", value: ["active"] },
                {
                    op: 'OR',
                    groups: [
                        { col: "views", op: "gt", value: 1000 },
                        { col: "likes", op: "gt", value: 50 }
                    ]
                }
            ]
        },
        { col: "fusion_total_damage", op: "gt", value: 150000000 }
    ]
}

export const isGroup = node => node?.groups && Array.isArray(node.groups);

// Strip values from page-filter conditions so those changes don't count as dirty.
// Structural changes (add/remove nodes) still trigger dirty regardless.
const stripPageFilterValues = (node) => {
    if (isGroup(node)) return { ...node, groups: node.groups.map(stripPageFilterValues) };
    if (node?.usePageFilters) { const { value, ...rest } = node; return rest; }
    return node;
};

const emptyGroup = () => ({
    op: 'AND',
    groups: []
});

const emptyCondition = (columns) => ({
    col: columns?.[0]?.name ?? '',
    op: 'filter',
    value: [],
    source_id: columns?.[0]?.source_id ?? null
});

// Committing a leaf's free-text fields (search key, prior-period step, display name) on
// every keystroke runs them through updateFilterGroups' immer producer, which re-renders
// the whole filter tree (every group/condition, every ConditionValueInput's options query)
// on each character — laggy enough to feel like dropped keystrokes/lost focus. Buffer
// locally and only call onChange once typing pauses or the field is blurred.
const DebouncedFieldInput = ({ value, onChange, delay = 400, ...props }) => {
    const { UI } = useContext(ThemeContext) || {};
    const { Input } = UI;
    const [local, setLocal] = useState(value ?? '');
    // onChange is a fresh closure from the parent on every render — read the latest
    // one via ref instead of a useEffect dep, so the debounce timer isn't reset by
    // unrelated parent re-renders (only a real edit to `local` should restart it).
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;

    useEffect(() => { setLocal(value ?? ''); }, [value]);

    useEffect(() => {
        if (local === (value ?? '')) return;
        const timeoutId = setTimeout(() => onChangeRef.current(local), delay);
        return () => clearTimeout(timeoutId);
    }, [local, value, delay]);

    const flush = () => { if (local !== (value ?? '')) onChangeRef.current(local); };

    return (
        <Input
            {...props}
            value={local}
            onChange={e => setLocal(e.target.value)}
            onBlur={flush}
        />
    );
};

// only in edit mode.
// `value` / `onSave` are optional overrides: when provided, the editor seeds from
// and commits to that tree instead of `state.filters` — used by the comparison-
// series menu to edit a variant's filter delta with the same builder. Columns /
// join still come from `state` (variants filter the same dataset). When omitted,
// behavior is identical to the original `state.filters` read/write.
// `joinSource` (optional): edit ONE join's own conditions ("Only rows where…" in the join
// editor) instead of the section's filters. The conditions are written against the joined
// dataset's own columns — bare names, no table alias (the join knows its alias) — so the
// column list is that dataset's, and the leaf settings that only mean something in a
// section's WHERE (aggregate, normal filter, external control) are left out.
// Pass it with `value` + `onSave`, as the comparison-series variants do.
export const ComplexFilters = ({ state, setState, value, onSave, joinSource }) => {
    const { UI, theme: themeFromContext = {} } = useContext(ThemeContext) || {};
    const { Pill, Icon, Popup, Switch, MultiSelect, FieldLabel, ColumnTypes: {select} } = UI;
    const t = { ...complexFiltersTheme, ...getComponentTheme(themeFromContext, 'pages.complexFilters') };
    const { apiLoad } = useContext(PageContext) || {};
    const existingCtx = useContext(ComponentContext);

    const { join } = state || {};
    const isJoinPresent = calculateIsJoinPresent(join);  //TODO MIGHT NEED TO ADD BACK IN CONDITIONAL about mergeStrat


    const joinColumns = useMemo(
        () => joinSource
            ? (joinSource.sourceInfo?.columns || []).map(c => ({ ...c, source_id: joinSource.source }))
            : null,
        [joinSource]
    );
    const columns = joinColumns || [
        ...(state.columns || []).filter(c => c.systemCol),
        ...(state.externalSource?.columns || [])
    ];
    // What the value editor resolves leaves against (section columns first — see
    // filterConditionColumns); the column picker above keeps listing `columns`.
    const conditionColumns = useMemo(
        () => joinColumns || filterConditionColumns(state.columns, state.externalSource?.columns),
        [joinColumns, state.columns, state.externalSource?.columns]
    );
    const isGrouping = !joinSource && (state.columns || []).some(c => c.group);

    const seed = joinSource ? value : (value ?? state?.filters);   // a join with no conditions yet starts empty
    const [filterGroups, updateFilterGroups] = useImmer(
        Object.entries(seed || {}).length ? seed : { op: 'AND', groups: [] }
    );

    // Cheap dirty check: structural changes always count; value changes only for
    // conditions that don't use page filters (their values are runtime-driven).
    const isDirty = useMemo(() => {
        const saved = (joinSource ? value : state?.filters) || { op: 'AND', groups: [] };
        return !isEqual(stripPageFilterValues(filterGroups), stripPageFilterValues(saved));
    }, [filterGroups, state?.filters, joinSource, value]);

    const [copied, setCopied] = useState(false);

    const handleCopyFilters = () => {
        navigator.clipboard.writeText(JSON.stringify(filterGroups));
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const handlePasteFilters = async () => {
        try {
            const text = await navigator.clipboard.readText();
            const parsed = JSON.parse(text);
            if (!parsed || typeof parsed.op !== 'string' || !Array.isArray(parsed.groups)) return;
            updateFilterGroups(() => parsed);
        } catch {
            // clipboard empty, not JSON, or permission denied — no-op
        }
    };

    // sync inbound: page filters → condition values
    const { pageState } = useContext(PageContext) || {};

    // useEffect(() => {
    //     const pageFilters = (pageState?.filters || []).reduce(
    //         (acc, curr) => ({...acc, [curr.searchKey]: curr.values}), {}
    //     );
    //
    //     if (!Object.keys(pageFilters).length) return;
    //
    //     // walk tree, check if any page-synced condition needs updating
    //     const needsUpdate = (node) => {
    //         if (isGroup(node)) return node.groups.some(needsUpdate);
    //         if (!node.usePageFilters) return false;
    //         const key = node.searchParamKey || node.col;
    //         const pageValues = pageFilters[key];
    //         if (!pageValues) return false;
    //         const normalized = Array.isArray(pageValues) ? pageValues : [pageValues];
    //         return !isEqual(node.value, normalized);
    //     };
    //
    //     if (!needsUpdate(filterGroups)) return;
    //
    //     updateFilterGroups(draft => {
    //         const update = (node) => {
    //             if (isGroup(node)) {
    //                 node.groups.forEach(update);
    //                 return;
    //             }
    //             if (!node.usePageFilters) return;
    //             const key = node.searchParamKey || node.col;
    //             const pageValues = pageFilters[key];
    //             if (!pageValues) return;
    //             const normalized = Array.isArray(pageValues) ? pageValues : [pageValues];
    //             if (!isEqual(node.value, normalized)) {
    //                 node.value = normalized;
    //             }
    //         };
    //         update(draft);
    //     });
    // }, [filterGroups]);

    // sync upward if needed
    const save = () => {
        if (onSave) {
            onSave(filterGroups);
            return;
        }
        setState(draft => {
            draft.filters = filterGroups;
        });
    };

    const addAtPath = (path, node) => {
        updateFilterGroups(draft => {
            let cursor = draft;
            for (const i of path) cursor = cursor.groups[i];
            cursor.groups.push(node);
        });
    };

    const updateNodeAtPath = (path, updater) => {
        updateFilterGroups(draft => {
            let cursor = draft;
            for (let i = 0; i < path.length - 1; i++) {
                cursor = cursor.groups[path[i]];
            }
            updater(path.length ? cursor.groups[path[path.length - 1]] : cursor);
        });
    };

    const removeAtPath = (path) => {
        updateFilterGroups(draft => {
            if (!path.length) {
                draft.groups = []; // deleting root group
            }

            let cursor = draft;
            for (let i = 0; i < path.length - 1; i++) {
                cursor = cursor.groups[path[i]];
            }
            cursor.groups.splice(path[path.length - 1], 1);
        });
    };

    const renderNode = (node, path = [], parentOp = 'AND', parentLeafSiblings = []) => {
        if (isGroup(node)) {
            const leafSiblings = node.groups.filter(child => !isGroup(child));
            const isRoot = !path.length;
            return (
                <div
                    key={path.join('.')}
                    className={`${t.groupWrapper} ${isRoot ? '' : t.groupWrapperNested}`}
                >
                    {/* Group header: "Match [All ▾] of the following" + remove */}
                    <div className={t.groupHeader}>
                        <div className={t.groupHeaderLabel}>
                            <span className={t.groupHeaderMatch}>Match</span>
                            <MultiSelect
                                singleSelectOnly
                                searchable={false}
                                value={node.op}
                                options={[
                                    { label: 'All', value: 'AND' },
                                    { label: 'Any', value: 'OR' },
                                ]}
                                onChange={value =>
                                    updateNodeAtPath(path, n => {
                                        n.op = value;
                                    })
                                }
                            />
                            <span>of the following</span>
                        </div>
                        {!isRoot && (
                            <Pill
                                activeStyle={'orange'}
                                text={<Icon icon={'TrashCan'} className={t.popupTrash} />}
                                title={'Remove group'}
                                onClick={() => removeAtPath(path)}
                            />
                        )}
                    </div>

                    {/* Children — no inline AND/OR labels between (the header
                        already conveys the relation). */}
                    {node.groups.length > 0 && (
                        <div className={t.groupChildren}>
                            {node.groups.map((child, i) =>
                                <React.Fragment key={`node_child_${i}`}>
                                    {renderNode(child, [...path, i], node.op, leafSiblings)}
                                </React.Fragment>
                            )}
                        </div>
                    )}

                    <div className={t.groupActions}>
                        <Pill
                            activeStyle={'blue'}
                            text={'+ Condition'}
                            onClick={() => addAtPath(path, emptyCondition(columns))}
                        />
                        <Pill
                            activeStyle={'blue'}
                            text={'+ Group'}
                            onClick={() => addAtPath(path, emptyGroup())}
                        />
                    </div>
                </div>
            );
        }

        // condition (leaf)
        const isStale = node.col && !columns.find(c => c.name === node.col);
        const siblingConditions = parentOp === 'AND' ? parentLeafSiblings.filter(s => s !== node) : [];
        const showValueEditor = !['is_null', 'is_not_null', 'empty', 'notempty'].includes(node.op);
        return (
            <div
                key={path.join('.')}
                className={`${t.leafWrapper} ${isStale ? t.leafWrapperStale : t.leafWrapperDefault}`}
            >
                {/* Top-right ellipsis menu — leaf-level toggles + remove. */}
                <div className={t.leafEllipsisWrapper}>
                    <Popup button={<Icon icon={'EllipsisVertical'} className={t.leafEllipsisIcon}/>} preventCloseOnClickOutside={false}>
                        {
                            () => (
                                <div className={t.popup}>
                                    <div className={t.popupRow}>
                                        <Icon icon={'Filter'} className={t.popupIcon} />
                                        <FieldLabel activeStyle="row" text="Is Multiselect:" />
                                        <Switch label={'Multi'}
                                                disabled={!['filter', 'exclude'].includes(node.op)}
                                                enabled={node.isMulti}
                                                setEnabled={value => updateNodeAtPath(path, n => { n.isMulti = value; })}
                                                size={'xs'}
                                        />
                                    </div>
                                    {isGrouping && (
                                        <div className={t.popupRow}>
                                            <Icon icon={'Filter'} className={t.popupIcon} />
                                            <FieldLabel activeStyle="row" text="Aggregate fn:" />
                                            <MultiSelect
                                                singleSelectOnly
                                                searchable={false}
                                                value={node.fn || ''}
                                                options={[
                                                    { label: 'none', value: '' },
                                                    { label: 'sum', value: 'sum' },
                                                    { label: 'count', value: 'count' },
                                                    { label: 'max', value: 'max' },
                                                    { label: 'list', value: 'list' },
                                                ]}
                                                onChange={value => updateNodeAtPath(path, n => { n.fn = value || undefined; })}
                                            />
                                        </div>
                                    )}
                                    <div className={t.popupRow}>
                                        <Icon icon={'Filter'} className={t.popupIcon} />
                                        <FieldLabel activeStyle="row" text="Use Page Filters:" />
                                        <Switch label={'Use Page Filters'}
                                                enabled={node.usePageFilters}
                                                setEnabled={value => updateNodeAtPath(path, n => {
                                                    n.usePageFilters = value;
                                                    if (value && !n.searchParamKey) {
                                                        n.searchParamKey = n.col;
                                                    }
                                                })}
                                                size={'xs'}
                                        />
                                        <DebouncedFieldInput
                                            disabled={!node.usePageFilters}
                                            value={node.searchParamKey || ''}
                                            placeholder={'search key'}
                                            onChange={v => updateNodeAtPath(path, n => { n.searchParamKey = v; })}
                                        />
                                    </div>
                                    {/* Include prior period — expands a single-select page value (e.g.
                                        year_record=2025) to also include the prior period(s) (2024) so a
                                        card can compute "vs prior" deltas with GROUP BY period + lag() +
                                        a formula column. See applyPageFilters in buildUdaConfig.js. */}
                                    <div className={t.popupRow}>
                                        <Icon icon={'Filter'} className={t.popupIcon} />
                                        <FieldLabel activeStyle="row" text="Include Prior Period:" />
                                        <Switch label={'Include Prior Period'}
                                                enabled={node.includePriorPeriod}
                                                setEnabled={value => updateNodeAtPath(path, n => { n.includePriorPeriod = value; })}
                                                size={'xs'}
                                                disabled={!node.usePageFilters}
                                        />
                                        <DebouncedFieldInput
                                            disabled={!node.usePageFilters || !node.includePriorPeriod}
                                            value={node.priorPeriodStep ?? ''}
                                            placeholder={'step (1)'}
                                            onChange={v => updateNodeAtPath(path, n => {
                                                n.priorPeriodStep = v === '' ? undefined : Number(v);
                                            })}
                                        />
                                    </div>
                                    {!joinSource && <div className={t.popupRow}>
                                        <Icon icon={'Filter'} className={t.popupIcon} />
                                        <FieldLabel activeStyle="row" text="External:" />
                                        <Switch label={'External'}
                                                enabled={node.isExternal}
                                                setEnabled={value => updateNodeAtPath(path, n => { n.isExternal = value; })}
                                                size={'xs'}
                                        />
                                    </div>}
                                    {node.isExternal && (
                                        <div className={t.popupRow}>
                                            <Icon icon={'Filter'} className={t.popupIcon} />
                                            <FieldLabel activeStyle="row" text="Display Name:" />
                                            <DebouncedFieldInput
                                                value={node.displayName || ''}
                                                placeholder={node.col || 'label…'}
                                                onChange={v => updateNodeAtPath(path, n => { n.displayName = v || undefined; })}
                                            />
                                        </div>
                                    )}
                                    {node.isExternal && (
                                        <div className={t.popupRow}>
                                            <Icon icon={'Filter'} className={t.popupIcon} />
                                            <FieldLabel activeStyle="row" text="Display:" />
                                            <MultiSelect
                                                singleSelectOnly
                                                searchable={false}
                                                value={node.display || ''}
                                                options={[
                                                    { label: 'compact', value: '' },
                                                    { label: 'expanded', value: 'expanded' },
                                                    { label: 'tabular', value: 'tabular' },
                                                ]}
                                                onChange={value => updateNodeAtPath(path, n => { n.display = value || undefined; })}
                                            />
                                        </div>
                                    )}
                                    {!joinSource && <div className={t.popupRow}>
                                        <Icon icon={'Filter'} className={t.popupIcon} />
                                        <FieldLabel activeStyle="row" text="Normal Filter:" />
                                        <Switch label={'Normal Filter'}
                                                enabled={node.isNormalFilter}
                                                setEnabled={value => updateNodeAtPath(path, n => {
                                                    n.isNormalFilter = value;
                                                    if (value && !n.valueCol) {
                                                        const valCol = columns.find(c => c.valueColumn)?.name || columns[0]?.name;
                                                        n.valueCol = valCol;
                                                    }
                                                    // fn can be set via the Aggregate fn dropdown;
                                                    // when unset, fnToTextMap.default uses max()
                                                })}
                                                size={'xs'}
                                        />
                                    </div>}
                                    {node.isNormalFilter && (
                                        <div className={t.popupRow}>
                                            <Icon icon={'Filter'} className={t.popupIcon} />
                                            <FieldLabel activeStyle="row" text="Value Column:" />
                                            <MultiSelect
                                                singleSelectOnly
                                                searchable={false}
                                                value={node.valueCol || ''}
                                                options={columns.map(c => ({
                                                    label: getColumnLabel(c),
                                                    value: c.name,
                                                }))}
                                                onChange={value => updateNodeAtPath(path, n => { n.valueCol = value; })}
                                            />
                                        </div>
                                    )}
                                    <div className={t.popupRemove} onClick={() => removeAtPath(path)}>
                                        <Icon icon={'TrashCan'} className={t.popupTrash} /> Remove
                                    </div>
                                </div>
                            )
                        }
                    </Popup>
                </div>

                {/* Stale-column warning (if any) above the fields. */}
                {isStale && <span className={t.leafStaleBadge}>stale</span>}

                {/* Each field on its own line: Column → Operation → Value. The
                    fieldWithEllipsisGutter row leaves space for the absolute-
                    positioned ellipsis in the top-right corner. */}
                <div className={t.fieldWithEllipsisGutter}>
                    <FieldLabel activeStyle="inline" text="Column" />
                    <MultiSelect
                        singleSelectOnly
                        searchable={true}
                        value={JSON.stringify(columns.find(c => c.name === node.col && (joinSource || c.source_id === node.source_id)))}
                        options={[
                            { label: 'Please select a column...', value: '' },
                            ...uniqWith(columns, isEqual).map(c => {
                                const tableAlias = c.source_id ? Object.keys(join?.sources).find(jSourceKey => join?.sources[jSourceKey].source === c.source_id) : 0;
                                const match = isJoinPresent && tableAlias?.match(/\d+$/);
                                const tableIdx = match ? Number(match) : 0;
                                return {
                                    // a join's own conditions list one dataset's columns: no table marker
                                    label: `${getColumnLabel(c)}${isJoinPresent && !joinSource ? ` 🔗${tableIdx}` : ''}`,
                                    value: JSON.stringify(c),
                                };
                            }),
                        ]}
                        onChange={raw => {
                            if (!raw) return;
                            updateNodeAtPath(path, n => {
                                const val = JSON.parse(raw);
                                n.col = val.name;
                                n.source_id = val.source_id;
                            });
                        }}
                    />
                </div>

                <div className={t.field}>
                    <FieldLabel activeStyle="inline" text="Operation" />
                    <MultiSelect
                        singleSelectOnly
                        searchable={false}
                        value={node.op}
                        options={[
                            { label: 'contains', value: 'filter' },
                            { label: 'does not contain', value: 'exclude' },
                            { label: 'partially contains', value: 'like' },
                            { label: ' > ', value: 'gt' },
                            { label: ' >= ', value: 'gte' },
                            { label: ' < ', value: 'lt' },
                            { label: ' <= ', value: 'lte' },
                            { label: 'exclude N/A', value: 'is_not_null' },
                            { label: 'show only N/As', value: 'is_null' },
                            // `empty` / `notempty` are unary — no value input (see showValueEditor).
                            { label: 'is empty', value: 'empty' },
                            { label: 'is not empty', value: 'notempty' },
                            // `time` is a structured op — only meaningful for date/timestamp
                            // columns. Surface it only when the selected column qualifies so
                            // it can't be applied to text/number columns.
                            ...(isTimeColumnType(columns.find(c => c.name === node.col)?.type)
                                ? [{ label: 'time filter', value: 'time' }]
                                : []),
                        ]}
                        onChange={newOp => {
                            const wasMulti = ['filter', 'exclude'].includes(node.op);
                            const isMulti = ['filter', 'exclude'].includes(newOp);
                            const wasTime = node.op === 'time';
                            const isTime = newOp === 'time';
                            updateNodeAtPath(path, n => {
                                n.op = newOp;
                                // Reset the value shape when switching between fundamentally
                                // different ops (multi vs scalar, time vs scalar, IS [NOT] NULL).
                                if (isTime !== wasTime || wasMulti !== isMulti || ['is_null', 'is_not_null', 'empty', 'notempty'].includes(newOp)) {
                                    if (isTime) n.value = {};
                                    else if (isMulti) n.value = [];
                                    else n.value = '';
                                }
                            });
                        }}
                    />
                </div>

                {showValueEditor && (
                    <div className={t.field}>
                        <FieldLabel activeStyle="inline" text="Value" />
                        <ConditionValueInput
                            node={node}
                            path={path}
                            columns={conditionColumns}
                            updateNodeAtPath={updateNodeAtPath}
                            siblingConditions={siblingConditions}
                        />
                    </div>
                )}
            </div>
        );
    };

    // When rendered outside the dataWrapper tree (e.g. inside sectionMenu),
    // ComponentContext has its empty default {} — provide the minimum needed for ConditionValueInput.
    const ctxValue = existingCtx?.apiLoad ? existingCtx : { apiLoad, state, setState };

    return (
        <ComponentContext.Provider value={ctxValue}>
            <div className={t.root}>
                {renderNode(filterGroups)}
                <div className={t.filterActions}>
                    <Pill
                        activeStyle={isDirty ? 'green' : 'blue'}
                        text={<Icon icon={'FloppyDisk'} className={'size-4'} />}
                        title={isDirty ? 'Save (unsaved changes)' : 'Save'}
                        onClick={save}
                    />
                    <Pill
                        activeStyle={copied ? 'green' : 'blue'}
                        text={<Icon icon={'Copy'} className={'size-4'} />}
                        title={'Copy filters'}
                        onClick={handleCopyFilters}
                    />
                    <Pill
                        activeStyle={'blue'}
                        text={<Icon icon={'Paste'} className={'size-4'} />}
                        title={'Paste filters (replaces current)'}
                        onClick={handlePasteFilters}
                    />
                </div>
            </div>
        </ComponentContext.Provider>
    );
};