import React, {memo, useCallback, useEffect, useId, useMemo, useRef, useState} from "react";
import {Link} from "react-router";
import {getComponentTheme, ThemeContext} from '../useTheme';
import {MountContext} from '../mountContext';
import {resolveMountPath} from '../../utils/mountPath';
import {carryPageVariables} from '../../utils/nav';
import {scrollToAnchor} from '../../utils/sectionAnchor';
import ColumnTypes from "../columnTypes";
import NavigableMenu from "./navigableMenu";
import CardColumnPicker from './CardColumnPicker';
import Icon from "./Icon";
import Tooltip from "./Tooltip";
import FieldLabel from "./FieldLabel";
import Textarea from "./Textarea";
import TableHeaderCell from "./table/components/TableHeaderCell";
import {
    isLayoutModelV2,
    resolveCardsPackMode,
    resolveCardsGridStyle,
    resolveCellTracks,
    resolveCellsGridStyle,
    resolveCellStyle,
    resolveCellFlexRow,
    resolveHeaderValueWidths,
    resolveCellBorderClass,
    resolveLinkAnchorStyle,
    describeResolvedPadding,
    compactScopeName,
    resolveCompactCss,
    resolveCompactCellAttrs,
} from './Card.layout';



const isEqualColumns = (column1, column2) =>
    column1?.name === column2?.name &&
    column1?.isDuplicate === column2?.isDuplicate &&
    column1?.copyNum === column2?.copyNum;

const getColIdName = col => col.normalName || col.name;

function buildCardColumnMenuItems({ attribute, controls, display, isEdit, setState }) {
    const colIdName = getColIdName(attribute);

    const moveColumn = (direction) => setState(draft => {
        const idx = draft.columns.findIndex(col => getColIdName(col) === colIdName);
        const newIdx = idx + direction;
        if (newIdx < 0 || newIdx >= draft.columns.length) return;
        const [removed] = draft.columns.splice(idx, 1);
        draft.columns.splice(newIdx, 0, removed);
    });

    const removeColumn = () => setState(draft => {
        const idx = draft.columns.findIndex(col => getColIdName(col) === colIdName);
        if (idx !== -1) draft.columns.splice(idx, 1);
    });

    const updateColumns = (key, value, onChange, dataFetch) => setState(draft => {
        const idx = draft.columns.findIndex(col => getColIdName(col) === colIdName);
        if (idx !== -1) {
            if (key) {
                draft.columns[idx][key] = value;
            } else {
                draft.columns[idx] = { ...(draft.columns[idx] || {}), ...(value || {}) };
            }
        }
        if (onChange) onChange({ attribute, key, value, columnIdx: idx });
        if (dataFetch && !draft.display.readyToLoad) draft.display.readyToLoad = true;
    });

    const staticItems = attribute.origin === 'static' ? [
        {
            name: 'Display Name',
            value: attribute.display_name,
            showValue: true,
            items: [{
                name: 'Display Name input',
                type: 'input',
                inputType: 'text',
                value: attribute.display_name,
                onChange: e => updateColumns('display_name', e?.target?.value ?? e)
            }]
        },
        {
            name: 'Static Value',
            value: attribute.staticValue,
            showValue: true,
            items: [{
                name: 'Static Value input',
                type: 'input',
                inputType: 'text',
                value: attribute.staticValue,
                onChange: e => updateColumns('staticValue', e?.target?.value ?? e)
            }]
        },
    ] : [];

    const pageParamsItems = [
        {
            name: 'Use Page Params',
            showLabel: true,
            type: 'toggle',
            enabled: !!attribute.usePageParams,
            setEnabled: v => updateColumns('usePageParams', v)
        },
        ...(attribute.usePageParams ? [{
            name: 'Page Param Key',
            value: attribute.pageParamKey,
            showValue: true,
            items: [{
                name: 'Page Param Key input',
                type: 'input',
                inputType: 'text',
                value: attribute.pageParamKey,
                onChange: e => updateColumns('pageParamKey', e?.target?.value ?? e)
            }]
        }] : []),
    ];

    return [
        ...staticItems,
        ...pageParamsItems,
        ...(controls?.inHeader || [])
        .filter(({ displayCdn }) =>
            typeof displayCdn === 'function' ? displayCdn({ attribute, display, isEdit }) :
            typeof displayCdn === 'boolean' ? displayCdn : true
        )
        .map(({ type, inputType, label, key, dataFetch, options, onChange, renderPos, renderCdn }) => {
            if (type === 'separator') {
                return {
                    name: label || `sep_${key || Math.random()}`,
                    type: 'separator',
                    ...(renderPos !== undefined && { renderPos }),
                    ...(renderCdn !== undefined && { renderCdn }),
                };
            }
            if (typeof type === 'function') {
                return {
                    name: label || key || 'control',
                    noHover: true,
                    ...(renderPos !== undefined && { renderPos }),
                    ...(renderCdn !== undefined && { renderCdn }),
                    type: (menuItem, { close, goBack, goHome } = {}) => type({
                        value: attribute[key],
                        setValue: v => updateColumns(key, v, onChange, dataFetch),
                        attribute,
                        setAttribute: v => updateColumns(undefined, v, onChange, dataFetch),
                        moveColumn,
                        removeColumn,
                        close,
                        goBack,
                        goHome
                    })
                };
            }
            if (type === 'toggle') {
                return {
                    name: label,
                    showLabel: true,
                    type: 'toggle',
                    enabled: attribute[key],
                    setEnabled: v => updateColumns(key, v, onChange, dataFetch)
                };
            }
            if (type === 'select') {
                // options may be a static array or a function that resolves at
                // menu-build time — used by the Column Type control so the
                // select reflects the live ColumnTypes registry (themes can
                // extend it after Card.config.jsx is imported).
                // `columns`: the card's own columns, for a control that picks a sibling
                // column of the row (Tooltip column, Hide when empty).
                const resolvedOptions = typeof options === 'function'
                    ? options({ attribute, isEdit, display, columns: controls?.cardColumns || [] }) || []
                    : (options || []);
                return {
                    name: label,
                    value: attribute[key],
                    showValue: true,
                    items: resolvedOptions.map(opt => ({
                        icon: opt.value === attribute[key] ? 'CircleCheck' : 'Blank',
                        name: opt.label,
                        onClickGoBack: true,
                        onClick: () => updateColumns(key, opt.value, onChange, dataFetch)
                    }))
                };
            }
            if (type === 'input') {
                return {
                    name: label,
                    value: attribute[key],
                    showValue: true,
                    items: [{
                        name: `${label} input`,
                        type: 'input',
                        inputType,
                        value: attribute[key],
                        onChange: e => updateColumns(key, e?.target?.value ?? e, onChange, dataFetch)
                    }]
                };
            }
            if (type === 'textarea') {
                return {
                    name: label,
                    value: attribute[key],
                    showValue: true,
                    noHover: true,
                    type: () => (
                        <div className={'p-2 w-full'}>
                            {/* UI.FieldLabel + UI.Textarea, theme defaults (2026-10-17, raw-HTML pass; was gray hardcoded) */}
                            <FieldLabel text={label}>
                                <Textarea
                                    value={attribute[key] || ''}
                                    onChange={e => updateColumns(key, e.target.value, onChange, dataFetch)}
                                />
                            </FieldLabel>
                        </div>
                    )
                };
            }
            return { name: label || key || String(type) };
        }),
    ];
}


const justifyClass = {
    left: 'justifyTextLeft',
    right: 'justifyTextRight',
    center: 'justifyTextCenter',
    full: {header: 'justifyTextLeft', value: 'justifyTextRight'}
};

// Per-side cell borders (mirrors sectionArray's `borderSides`). Composes
// cellBorderTop/Right/Bottom/Left (cellBorderBelow = legacy alias for bottom)
// from theme.cellBorderSides — side-specific so one side never bleeds to others.
const cellBorderSides = (attr, theme) => {
    const m = theme?.cellBorderSides || {};
    const out = [];
    if (attr.cellBorderTop) out.push(m.top);
    if (attr.cellBorderRight) out.push(m.right);
    if (attr.cellBorderBottom || attr.cellBorderBelow) out.push(m.bottom);
    if (attr.cellBorderLeft) out.push(m.left);
    return out.filter(Boolean).join(' ');
};
// Header text-transform. Default '' = as-authored (the Card no longer force-
// capitalizes headers). Authors opt into a transform via the `headerCase` column control.
const caseClass = {
    '': '',
    capitalize: 'capitalize',
    uppercase: 'uppercase',
    lowercase: 'lowercase',
};



const parseIfJson = strValue => {
    if (typeof strValue === 'object') return strValue;

    try {
        return JSON.parse(strValue)
    }catch (e){
        return {}
    }
}

function normalizeValue(value, key='value') {
    if (Array.isArray(value)) {
        return value.map(v => v && typeof v === 'object' && v.hasOwnProperty(key) ? v[key] : v);
    }
    return value && typeof value === 'object' && value.hasOwnProperty(key) ? value[key] : value;
}

function normalizeValueForSearchParams(value, searchParamsType) {
    if(Array.isArray(value)){
        return value.map(v =>
            typeof v === 'object' && v?.hasOwnProperty('originalValue') && searchParamsType === 'rawValue' ?
                v.originalValue :
                typeof v === 'object' && v?.hasOwnProperty('value') ?
                    v.value : v
        ).join('|||')
    }

    return typeof value === 'object' && value?.hasOwnProperty('originalValue') && searchParamsType === 'rawValue' ?
            value.originalValue :
            typeof value === 'object' && value?.hasOwnProperty('value') ?
                value.value : value;
}

const DefaultComp = ({value, className}) => <div className={className}>{typeof value === 'object' ? JSON.stringify(value) : value}</div>;

const CompWrapper = ({
                      attribute, value, rawValue, className,
                         componentWrapperClassName, // useful in edit mode to control edit comp width
                      isValueFormatted, id,
                      editFieldClassName, // the dataCard style's `editField` (unset = 'border'): the edit component's frame
                      editFieldStyle, // the dataCard style's `editFieldStyle`: a UI.Input named style for a text field
                      updateItem, liveEdit, tmpItem, setTmpItem, allowEdit, formatFunctions,
                      isNewItem, newItem, setNewItem, // when allowAddNewItem is on
                      addItem, // the add form's add (a lookup with addOnPick adds on pick)
                  }) => {
    // `static` columns are chrome (a fixed staticValue, e.g. an eyebrow/label) with nothing to
    // edit — never put them in edit mode, so they don't render an EditComp or the edit-mode
    // `border` outline inside an allowEditInView card. `editable: false` opts a DATA column out
    // the same way (it was already excluded from save payloads — dataWrapper's editableColumns —
    // but still rendered pointless edit chrome; e.g. a pre-filled read-only field on an
    // allowAdddNew form card).
    const editMode = (allowEdit || (isNewItem && setNewItem && !tmpItem.id))
        && attribute.origin !== 'static' && attribute.editable !== false;
    const compIdEdit = `${attribute.name}-${id}`;
    const Comp = ColumnTypes[attribute.type]?.[editMode ? 'EditComp' : 'ViewComp'] || DefaultComp;
    // Strip the column's data `key` field before spreading — otherwise React reads
    // the spread `key` as its own key prop and warns ("a key prop is being spread
    // into JSX"). The column is still identified by `name` everywhere else.
    const { key: _columnKey, ...attributeProps } = attribute;

    const options = useMemo(() => {
        const isDropDownCol = ['select', 'multiselect', 'radio'].includes(attribute.type);
        const optionsContainFilters = (attribute.options || []).some(o => o.filter);

        if(!isDropDownCol) return;
        if(!optionsContainFilters) return attribute.options;

        return attribute.options.filter(o => {
            if(!o.filter) return true;

            const optionFilter = parseIfJson(o.filter);
            return Object.keys(optionFilter).reduce((acc, col) => {
                const depValue = (isNewItem ? newItem : tmpItem)[col];
                if (depValue === undefined || depValue === null) return false;
                return acc && optionFilter[col].includes(depValue.toString())
            }, true);
        });
    }, [attribute.type, attribute.options, isNewItem, newItem, tmpItem])

    const optionsMeta = useMemo(() => {
        const meta = parseIfJson(attribute.meta_lookup);
        return meta?.view_id ? undefined : meta;
    }, [attribute.meta_lookup]);

    const onChange = useCallback(newValue => {
        if(!editMode) return;
        const isFormLikeEdit = !liveEdit && tmpItem?.id && setTmpItem; // gives submit and clear buttons
        const isLiveEdit = liveEdit && tmpItem?.id && updateItem; // saves on the fly
        const isAddingNewItem = isNewItem && !tmpItem?.id && setNewItem;

        if (isFormLikeEdit) {
            setTmpItem(prev => ({
                ...prev,
                [attribute.name]: newValue,
            }));
            return;
        }

        if (isLiveEdit) {
            updateItem(newValue, attribute, {
                id,
                [attribute.name]: newValue,
            });
            return;
        }

        if (isAddingNewItem) {
            setNewItem(prev => ({
                ...prev,
                [attribute.name]: newValue,
            }));
        }
    }, [editMode, liveEdit, isNewItem, id, attribute.name, setTmpItem, setNewItem, updateItem, tmpItem?.id]);

    // Several columns of the row at once, for a column type that fills its siblings (lookup: a picked album sets
    // album, artist, cover, genre…). Same three paths as onChange; a live edit saves them in one row update.
    const onChangeRow = useCallback(patch => {
        if(!editMode || !patch || typeof patch !== 'object') return;
        const isFormLikeEdit = !liveEdit && tmpItem?.id && setTmpItem;
        const isLiveEdit = liveEdit && tmpItem?.id && updateItem;
        const isAddingNewItem = isNewItem && !tmpItem?.id && setNewItem;
        if (isFormLikeEdit) { setTmpItem(prev => ({ ...prev, ...patch })); return; }
        if (isLiveEdit) {
            const own = attribute.name in patch ? patch[attribute.name] : tmpItem?.[attribute.name];
            updateItem(own, attribute, { id, ...patch });
            return;
        }
        if (isAddingNewItem) setNewItem(prev => ({ ...prev, ...patch }));
    }, [editMode, liveEdit, isNewItem, id, attribute, setTmpItem, setNewItem, updateItem, tmpItem]);

    if(!editMode && (
        attribute.isImg ||
        attribute.isLink ||
        (['icon', 'color'].includes(attribute.formatFn) && formatFunctions[attribute.formatFn])
    )) {
        // no special components needed
        return value
    }

    // `row` exposes the full data record to the column-type Comp so composite
    // column types (e.g. wcdb stream_player) can pull sibling fields without
    // needing one Card column per piece of metadata.
    const row = isNewItem ? newItem : tmpItem;

    return (
        <div className={componentWrapperClassName}>
            <Comp value={editMode && isValueFormatted ? rawValue : value}
                  placeholder={'please enter value...'}
                  id={compIdEdit}
                  onChange={onChange}
                  // only to a column type that declares it fills its row (`fillsRow`, e.g. lookup): any other
                  // would pass the unknown props through to the DOM
                  {...(ColumnTypes[attribute.type]?.fillsRow ? { onChangeRow, ...(isNewItem && addItem ? { addItem, isNewItem: true } : {}) } : {})}
                  className={`${editMode ? (editFieldClassName ?? 'border') : ''} ${className}`}
                  // a style's editFieldStyle picks the text field's own look (TextEdit / TextareaEdit pass it
                  // to UI.Input as activeStyle — Input takes no className); only passed when a style sets one
                  {...(editMode && editFieldStyle ? { fieldStyle: editFieldStyle } : {})}
                  {...attributeProps}
                  row={row}
                  options={options}
                  meta={optionsMeta}
                  hideControls={attribute.type==='lexical' && !attribute.showToolbar}
                  showBorder={attribute.type==='lexical' && editMode}
            />
    </div>)
}

const CardColumnField = ({
    attr, theme, cellBorder, cellsPadding, reverse,
    headerValueLayout, headerWidth, valueWidth,
    allowAdddNew, liveEdit, isDms, allowEdit,
    tmpItem, setTmpItem, isNewItem, newItem, setNewItem, updateItem, addItem,
    formatFunctions, controls, setState, isEdit, display,
    pickerLeft, pickerRight, pickerTop, pickerBottom,
    onColumnClick,
}) => {
    const [hovered, setHovered] = useState(false);
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const visible = hovered || isMenuOpen;
    const cellRef = useRef(null);
    // Which pattern mount this card is rendering under, for site-absolute link
    // cells. `{}` outside the page pattern → today's behavior.
    const mount = React.useContext(MountContext);
    const {isLink, isLinkExternal, location, linkText, isImg, imageSrc, imageLocation, imageExtension, imageSize} = attr || {};
    // cardHints: optional metadata declared by a column type (typically a
    // theme-registered one) that lets the type opt out of the field chrome.
    // Built-in types ship without hints, so the empty-object fallback is a
    // strict no-op for legacy columns.
    const hints = ColumnTypes[attr?.type]?.cardHints || {};
    const fullBleed = !!hints.fullBleed;
    const source = isNewItem ? newItem : tmpItem;
    const rawValue = attr.origin === 'static'
        ? attr.staticValue
        // ?? not ||: a calculated column's data is keyed under normalName only (getData keys each
        // row by normalName || name), so a falsy value there (count of 0) must not fall through to
        // the absent name key — that rendered aggregate zeros as blank cells.
        : source?.[attr.normalName] ?? source?.[attr.name];
    const id = tmpItem?.id;
    // Resolve the image src BEFORE rendering, so an unresolvable one renders
    // nothing instead of a broken-image glyph. An image column over a nullable
    // field is normal (not every show has a photo, not every track has cover
    // art), and the old unconditional <img> emitted `src={undefined}` — or
    // `${imageLocation}/undefined.jpg` — on every such row, which the browser
    // draws as a broken icon. `imageSrc` alone is still valid: that is a static
    // image that needs no row value.
    const imgValue = rawValue?.value ?? rawValue;
    const hasImgValue = imgValue !== undefined && imgValue !== null && String(imgValue) !== '';
    const imgSrc = imageLocation
        ? (hasImgValue ? `${imageLocation}/${imgValue}${imageExtension ? `.${imageExtension}` : ``}` : '')
        : (imageSrc || (hasImgValue ? imgValue : ''));
    const value =
        isImg ?
            (imgSrc
                ? <img className={theme[imageSize] || theme.imgDefault} alt={' '} src={imgSrc}/>
                : null) :
            ['icon', 'color'].includes(attr.formatFn) && formatFunctions[attr.formatFn] ?
                <div className={theme.iconAndColorValues}>
                    {formatFunctions[attr.formatFn](rawValue?.value || rawValue, attr.isDollar, Icon, attr)}
                </div> :
                // `combine` reads a sibling row field, so it needs `source` (the
                // row) and `attr`. Skip the trailing `.replaceAll(' ', '')` that
                // the generic branch applies — the combine separator carries
                // intentional whitespace that the numeric formatters don't.
                attr.formatFn === 'combine' && formatFunctions.combine ?
                    formatFunctions.combine(rawValue?.value ?? rawValue, source, attr) :
                attr.formatFn && formatFunctions[attr.formatFn] ?
                    // The trailing `.replaceAll(' ', '')` is a numeric-formatter
                    // cleanup. A formatter registered with `preserveSpaces`
                    // (a label formatter like "Mon, Sep 14, 2026") opts out; all
                    // built-ins keep the strip, so their output is unchanged.
                    (formatFunctions[attr.formatFn].preserveSpaces
                        ? formatFunctions[attr.formatFn](rawValue?.value || rawValue, attr.isDollar)
                        : formatFunctions[attr.formatFn](rawValue?.value || rawValue, attr.isDollar).replaceAll(' ', '')) :
                    rawValue;

    const formatClass = attr.formatFn === 'title' ? 'capitalize' : '';
    const isValueFormatted = isImg || Boolean(formatFunctions[attr.formatFn]);
    // Header alignment is independent of value `justify`; defaults to left
    // (the header always rendered left before, so this is backward-compatible).
    const headerTextJustifyClass = justifyClass[attr.headerJustify || 'left']?.header || justifyClass[attr.headerJustify || 'left'];
    const valueTextJustifyClass = justifyClass[attr.justify || 'left']?.value || justifyClass[attr.justify || 'left'];
    let valueFormattedForSearchParams, valueFormattedForDisplay, valueFormattedForEdit, searchParams, url;

    valueFormattedForDisplay = normalizeValue(value);
    valueFormattedForEdit = normalizeValue(value, 'originalValue');

    if(isLink){
        valueFormattedForSearchParams = normalizeValueForSearchParams(value, attr.searchParams);
        // searchParamsCol: source the link param from ANOTHER column's value on this row — display
        // one field, link by another (ported from TableCell; BC: only engaged when the attribute
        // sets `searchParamsCol`).
        const colLinkVal = attr.searchParamsCol != null
            ? (() => { const cv = source?.[attr.searchParamsCol]; return cv && typeof cv === 'object' ? (cv.originalValue ?? cv.value ?? '') : (cv ?? ''); })()
            : null;
        searchParams =
            attr.searchParams === 'id' ? encodeURIComponent(id) :
                attr.searchParamsCol != null ? encodeURIComponent(colLinkVal) :
                ['value', 'rawValue'].includes(attr.searchParams) ?
                    encodeURIComponent(valueFormattedForSearchParams) : ``;
        if (attr.persistSearchParams && location) {
            const rawSearchParamValue =
                attr.searchParams === 'id' ? id :
                ['value', 'rawValue'].includes(attr.searchParams) ? valueFormattedForSearchParams : null;
            const qIdx = location.indexOf('?');
            const basePath = qIdx !== -1 ? location.slice(0, qIdx) : location;
            const currentParams = new URLSearchParams(window.location.search);
            if (qIdx !== -1) {
                new URLSearchParams(location.slice(qIdx + 1)).forEach((v, k) => currentParams.set(k, v));
            }
            if (rawSearchParamValue !== null) {
                const locationKey = qIdx !== -1 ? location.slice(qIdx + 1).split('=')[0] : null;
                if (locationKey) currentParams.set(locationKey, rawSearchParamValue);
            }
            url = `${basePath}?${currentParams.toString()}`;
        } else {
            url = `${location || valueFormattedForDisplay}${searchParams}`;
        }
        // A site-absolute destination — the column's `location` or, as in the
        // Freight Atlas maps gallery, a `/freight_atlas?layers=…` value carried in
        // the row's own data — is written against the pattern's PRIMARY layout.
        // Re-point it at the mount being served. No-op on a root mount and on
        // another pattern's path. Same treatment as TableCell's LinkComp; see
        // utils/mountPath.js.
        url = resolveMountPath(url, mount?.baseUrl, mount?.siteRootPaths);
        // "Keep Page Variables": the link brings the URL page variables its destination page
        // declares (utils/nav.js carryPageVariables). The link's own params win.
        if (attr.keepPageVariables && !attr.persistSearchParams && typeof window !== 'undefined') {
            url = carryPageVariables(url, window.location.search, mount?.pageVariables, { link: true, baseUrl: mount?.baseUrl });
        }
    }

    const wrapperFlexClass = headerValueLayout === 'col' && !reverse ? theme.itemFlexCol :
        headerValueLayout === 'row' && !reverse ? theme.itemFlexRow :
            headerValueLayout === 'col' && reverse ? theme.itemFlexColReverse :
                headerValueLayout === 'row' && reverse ? theme.itemFlexRowReverse : ''

    // Per-side cell borders (cellBorderTop/Right/Bottom/Left; cellBorderBelow = bottom).
    const sidedBorder = cellBorderSides(attr, theme);
    // Cell chrome: v1 ships an always-on transparent border fallback (+2px);
    // v2 drops it and hover uses an outline. See Card.layout.js.
    const layoutModelV2 = isLayoutModelV2(theme);
    const borderClass = resolveCellBorderClass({
        editHover: isEdit && visible, cellBorder, sidedBorder, theme, layoutModelV2,
    });

    const wrapperViewClass = `${theme.headerValueWrapperSimpleView || ''} ${sidedBorder} ${borderClass}`;

    // The cell's whole inline geometry — spans, padding precedence
    // (side-specific > cellPadding > cellsPadding > v2 theme cellGutter),
    // explicit-zero contract, defined-keys-only emission — lives in
    // Card.layout.js so it's readable and testable in one place.
    // `cellContentVAlign` centres/pins the cell's CONTENT without moving the cell,
    // so it emits a FLEX property — and which one means "vertical" depends on the
    // direction this wrapper actually renders in: `wrapperFlexClass` above when
    // headerValueLayout is set, otherwise whatever the theme's headerValueWrapper
    // bakes. resolveCellFlexRow answers exactly that (and is NOT `isRowLayout`
    // below, which reads "unset ⇒ row" for the header/value width split).
    const cellFlexRow = resolveCellFlexRow({ headerValueLayout, headerValueWrapper: theme.headerValueWrapper });

    const style = resolveCellStyle({
        attr, hints, display, cellsPadding, layoutModelV2, cellGutter: theme.cellGutter, cellFlexRow,
    });

    // Link cells: the token lands on the <a>/<Link> below (see the value div's
    // comment), where an INLINE box's line-height cannot size its line box.
    // `resolveLinkAnchorStyle` blockifies the anchor so the token's own leading
    // becomes the strut — unless the token declares a display of its own, in
    // which case it is left exactly as it was. See Card.layout.js.
    const linkClass = (attr.valueFontStyle && attr.valueFontStyle !== 'button')
        ? (theme[attr.valueFontStyle] || '') : (theme.linkColValue || '');
    const linkStyle = resolveLinkAnchorStyle(linkClass);

    const hasMenu = isEdit && controls?.inHeader?.length && setState;
    const isRowLayout = !headerValueLayout || headerValueLayout === 'row';

    // fullBleed wrappers have a fixed height + overflow-hidden, so the menu
    // button needs an explicit top corner placement to avoid landing below
    // the visible area in natural flow. z-10 keeps it above the banner content.
    const menuButtonClass = fullBleed
        ? `absolute top-1 right-1 z-10 shrink-0 ${visible ? 'opacity-100' : 'opacity-0'}`
        : `absolute right-0 shrink-0 ${visible ? 'opacity-100' : 'opacity-0'}`;
    const menuButton = hasMenu && (
        <span className={menuButtonClass}>
            <NavigableMenu
                config={buildCardColumnMenuItems({ attribute: attr, controls, display, isEdit, setState })}
                title={attr.customName || attr.display_name || attr.normalName || attr.name}
                preferredPosition={'right'}
                showTitle={false}
                showBreadcrumbs={true}
                onOpenChange={setIsMenuOpen}
            />
        </span>
    );

    // activeOnSearchParam: CardSection (the page-pattern wrapper) resolved which
    // link cells' `location` params match the live page filters and passed the
    // per-column result here via controls. The active tint is a themed class
    // (`theme.cellActive`) — empty by default so cards without an override render
    // identically; brand themes supply the highlight.
    const isActiveCell = !!controls?.activeColumns?.[attr?.normalName || attr?.name];
    const activeClass = isActiveCell ? (theme.cellActive || '') : '';

    // fullBleed columns get a bare wrapper (no padding/border/rounded chrome)
    // and the field header is suppressed — they own their own visual surface.
    const wrapperClass = fullBleed
        ? `relative ${theme.headerValueWrapperFullBleed || 'w-full relative'}`
        : `relative ${theme.headerValueWrapper} ${wrapperFlexClass} ${wrapperViewClass}`;
    const headerVisible = !fullBleed && (!attr.hideHeader || (hasMenu && !isRowLayout));

    // A row column's plain value, whatever shape the loader left it in.
    const rowText = (key) => {
        const v = key === undefined ? rawValue : source?.[key];
        const plain = v && typeof v === 'object' ? (v.value ?? v.originalValue) : v;
        return plain === undefined || plain === null ? '' : String(plain);
    };

    // Hide when empty: the cell (header included) leaves the grid when its own value, or
    // the named sibling column's, is empty — a compared place's cells when no comparison is
    // picked. View only: an author still needs the cell, and its menu, while editing.
    // `true` = this cell; a string = that column (how a static label follows a data cell).
    if (attr.hideWhenEmpty && !isEdit && !isNewItem
        && rowText(attr.hideWhenEmpty === true ? undefined : attr.hideWhenEmpty).trim() === '') return null;

    // Tooltip column: another column of the row whose text shows while the cell is hovered.
    const tooltipText = attr.tooltipColumn && !isEdit ? rowText(attr.tooltipColumn) : '';

    // Row-layout width split — a hidden header/value must not reserve its share.
    const { headerMaxWidth, valueMaxWidth } = resolveHeaderValueWidths({
        isRowLayout, hideHeader: attr.hideHeader, hideValue: attr.hideValue, headerWidth, valueWidth,
    });

    return (
        <div
            className={`${wrapperClass}${onColumnClick ? ' cursor-pointer' : ''}${activeClass ? ` ${activeClass}` : ''}`}
            style={style}
            // Compact layout: hide/span/justify hooks for the Card's @container rules
            // (empty unless display.compactBelow is set — see Card.layout.js).
            {...resolveCompactCellAttrs(attr, display)}
            // Introspection (edit mode only): one devtools glance answers
            // "which column is this cell and where does its padding come from".
            {...(isEdit ? {
                'data-cell': attr.normalName || attr.name,
                'data-pad': describeResolvedPadding(style),
            } : {})}
            ref={cellRef}
            onClick={onColumnClick}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => { if (!isMenuOpen) setHovered(false); }}
        >
            {tooltipText ? <Tooltip anchorRef={cellRef} show={hovered} text={tooltipText} /> : null}
            {pickerLeft}
            {pickerRight}
            {pickerTop}
            {pickerBottom}
            {/* Header area — always rendered when there's a label or a menu in col layout */}
            {headerVisible && (
                <div
                    className={`${attr.hideHeader ? '' : `${attr.headerFontStyle === 'button' ? theme.linkColValue : theme.header} ${theme[headerTextJustifyClass] || ''} ${caseClass[attr.headerCase || '']}`}`}
                    style={{maxWidth: headerMaxWidth}}
                >
                    {!attr.hideHeader && (
                        <span className={`${theme[attr.headerFontStyle || 'textXS']}`}>
                            {attr.customName || attr.display_name || attr.normalName || attr.name}
                            {attr?.description ? <DefaultComp className={theme.description} value={attr.description} /> : null}
                        </span>
                    )}
                </div>
            )}
            {
                attr.hideValue ? null :
                    <div className={
                        // A styled link cell puts valueFontStyle on the <a>/<Link> below — repeating
                        // it here doubled box-shaped tokens (chip, btnPrimary) into a phantom second
                        // box. Text tokens nested harmlessly, which hid this until a box token hit it.
                        `${theme.value} ${theme[valueTextJustifyClass]} ${(isLink && !(allowEdit || attr.allowEditInView)) ? '' : theme[(attr.valueFontStyle && attr.valueFontStyle !== 'button') ? attr.valueFontStyle : 'textXS']} ${formatClass}
                        `} style={{maxWidth: valueMaxWidth}}>
                        {
                            isLink && !(allowEdit || attr.allowEditInView) ?
                                (isLinkExternal ?
                                <a className={linkClass}
                                   style={linkStyle}
                                   target="_blank"
                                   rel="noopener noreferrer"
                                   href={url}
                                >
                                    <CompWrapper attribute={attr}
                                                 value={linkText || valueFormattedForDisplay}
                                                 rawValue={valueFormattedForEdit}
                                                 isValueFormatted={isValueFormatted}
                                                 updateItem={isNewItem ? undefined : updateItem}
                                                 liveEdit={liveEdit}
                                                 tmpItem={tmpItem}
                                                 setTmpItem={setTmpItem}
                                                 isNewItem={isNewItem}
                                                 newItem={isNewItem ? newItem : undefined}
                                                 setNewItem={isNewItem ? setNewItem : undefined}
                                                 addItem={isNewItem ? addItem : undefined}
                                                 id={id}
                                                 allowEdit={allowEdit || attr.allowEditInView}
                                                 formatFunctions={formatFunctions}
                                                 editFieldClassName={theme.editField} editFieldStyle={theme.editFieldStyle}
                                                 className={`${theme[valueTextJustifyClass]} ${theme.valueWrapper}`}
                                                 componentWrapperClassName={theme.componentWrapper}
                                    />
                                </a> :
                                <Link className={linkClass} style={linkStyle} to={url}
                                      // An in-page anchor (`location: '#playlists'`) scrolls to the
                                      // element with that id (a section's `anchorId`) instead of
                                      // navigating: the router would rewrite the URL and could drop
                                      // the page's search params on the way.
                                      onClick={typeof location === 'string' && location.startsWith('#') ? (e) => {
                                          e.preventDefault();
                                          scrollToAnchor(location);
                                      } : undefined}>
                                    <CompWrapper attribute={attr}
                                                 value={linkText || valueFormattedForDisplay}
                                                 rawValue={valueFormattedForEdit}
                                                 isValueFormatted={isValueFormatted}
                                                 updateItem={isNewItem ? undefined : updateItem}
                                                 liveEdit={liveEdit}
                                                 tmpItem={tmpItem}
                                                 setTmpItem={setTmpItem}
                                                 isNewItem={isNewItem}
                                                 newItem={isNewItem ? newItem : undefined}
                                                 setNewItem={isNewItem ? setNewItem : undefined}
                                                 addItem={isNewItem ? addItem : undefined}
                                                 id={id}
                                                 allowEdit={allowEdit || attr.allowEditInView}
                                                 formatFunctions={formatFunctions}
                                                 editFieldClassName={theme.editField} editFieldStyle={theme.editFieldStyle}
                                                 className={`${theme[valueTextJustifyClass]} ${theme.valueWrapper}`}
                                                 componentWrapperClassName={theme.componentWrapper}
                                    />
                                </Link>) :
                                attr.valueFontStyle === 'button' ?
                                <span className={theme.linkColValue || ''}>
                                    <CompWrapper attribute={attr}
                                                 value={valueFormattedForDisplay}
                                                 rawValue={valueFormattedForEdit}
                                                 isValueFormatted={isValueFormatted}
                                                 updateItem={isNewItem ? undefined : updateItem}
                                                 liveEdit={liveEdit}
                                                 tmpItem={tmpItem}
                                                 setTmpItem={setTmpItem}
                                                 isNewItem={isNewItem}
                                                 newItem={isNewItem ? newItem : undefined}
                                                 setNewItem={isNewItem ? setNewItem : undefined}
                                                 addItem={isNewItem ? addItem : undefined}
                                                 id={id}
                                                 allowEdit={allowEdit || attr.allowEditInView}
                                                 formatFunctions={formatFunctions}
                                                 editFieldClassName={theme.editField} editFieldStyle={theme.editFieldStyle}
                                                 className={`${theme[valueTextJustifyClass]} ${theme.valueWrapper}`}
                                                 componentWrapperClassName={theme.componentWrapper}
                                    />
                                </span> :
                                <CompWrapper attribute={attr}
                                             value={valueFormattedForDisplay}
                                             rawValue={valueFormattedForEdit}
                                             isValueFormatted={isValueFormatted}
                                             updateItem={isNewItem ? undefined : updateItem}
                                             liveEdit={liveEdit}
                                             tmpItem={tmpItem}
                                             setTmpItem={setTmpItem}
                                             isNewItem={isNewItem}
                                             newItem={isNewItem ? newItem : undefined}
                                             setNewItem={isNewItem ? setNewItem : undefined}
                                             addItem={isNewItem ? addItem : undefined}
                                             id={id}
                                             allowEdit={allowEdit || attr.allowEditInView}
                                             formatFunctions={formatFunctions}
                                             editFieldClassName={theme.editField} editFieldStyle={theme.editFieldStyle}
                                             className={`${theme[valueTextJustifyClass]} ${theme.valueWrapper}`}
                                             componentWrapperClassName={theme.componentWrapper}
                                />
                        }
                    </div>
            }
            {/* subValueCol: render a SIBLING column's value (usually a selectOnly
                aggregate) as a subline inside this cell — the stat-card
                "N% of actions" row. `subValueFontStyle` picks its type token;
                absent → no output, so every existing cell is unchanged. */}
            {attr.subValueCol ? (() => {
                const sv = source?.[attr.subValueCol];
                const svVal = sv !== null && sv !== undefined && typeof sv === 'object'
                    ? (sv.value ?? sv.originalValue ?? '') : sv;
                return (svVal === undefined || svVal === null || svVal === '') ? null : (
                    <div className={`${theme[attr.subValueFontStyle] || ''} ${theme[valueTextJustifyClass] || ''}`}>
                        {svVal}
                    </div>
                );
            })() : null}
            {menuButton}
        </div>
    );
};

const RenderItem = memo(function RenderItem ({
                                                 theme,
                                                 reverse, cardBorder, cellBorder, cellsPadding, allowAdddNew,
                                                 headerValueLayout, headerWidth, valueWidth, liveEdit, // state.display
                                                 isDms, // state.sourceInfo
                                                 item, newItem, setNewItem, addItem, updateItem, removeItem, allowEdit,
                                                 allowDelete, deleteItemLabel, // state.display (via the spread)
                                                 subWrapperStyle, compactScope,
                                                 columns, visibleColumns,
                                                 formatFunctions= {},
                                                 controls, setState, isEdit, display,
                                                 reorder, // display.reorderBy: { index, count, move(to), startDrag(e), dragging, over }
                                             }) {
    const { UI } = React.useContext(ThemeContext) || {};
    const { Button } = UI || {};
    const [tmpItem, setTmpItem] = useState(item || {}); // for form edit controls
    // Two-step delete: the first click swaps the button for Confirm / Keep, so a
    // stray click cannot remove a row and no native dialog is needed.
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [cardHovered, setCardHovered] = useState(false);
    const [isPickerOpen, setIsPickerOpen] = useState(false);

    const highlightedItem = controls?.highlightedItem;
    const isHighlighted = useMemo(() => {
        if (!highlightedItem) return false;
        const rawVal = item?.[highlightedItem.column];
        const itemValue = rawVal && typeof rawVal === 'object' ? (rawVal.value ?? rawVal.originalValue ?? rawVal) : rawVal;
        const paramValue = typeof highlightedItem.value === 'string' ? highlightedItem.value : String(highlightedItem.value ?? '');
        const itemStr = typeof itemValue === 'string' ? itemValue : String(itemValue ?? '');
        return paramValue === itemStr;
    }, [highlightedItem, item]);

    // Themable, with the previous literals as the fallback so every existing
    // consumer renders byte-identically. A brand that wants its own marker —
    // WCDB tints the on-air row in the station's red — sets `itemHighlight` /
    // `itemHighlightBorder` on its dataCard style instead of being stuck with
    // amber.
    const highlightClass = isHighlighted
        ? highlightedItem?.style === 'border'
            ? (theme.itemHighlightBorder || 'ring-2 ring-amber-400')
            : (theme.itemHighlight || 'bg-amber-100')
        : '';

    const [isSaving, setIsSaving] = useState(false);
    const isSavingRef = useRef(false);

    useEffect(() => {
        setTmpItem(item);
        if (isSavingRef.current) {
            isSavingRef.current = false;
            setIsSaving(false);
        }
    }, [item]);

    const isFormLikeEditMode = (allowEdit || visibleColumns.some(c => c.allowEditInView)) && !liveEdit && item.id;

    const triggerSaveToken = controls?.triggerSaveToken;
    const prevSaveTokenRef = useRef(triggerSaveToken);

    useEffect(() => {
        if (triggerSaveToken === undefined || triggerSaveToken === prevSaveTokenRef.current) return;
        prevSaveTokenRef.current = triggerSaveToken;
        if (isFormLikeEditMode) {
            const hasPendingChanges = Object.keys(tmpItem).some(k => tmpItem[k] !== item[k]);
            if (hasPendingChanges) {
                isSavingRef.current = true;
                setIsSaving(true);
                updateItem(undefined, undefined, tmpItem);
            }
        }
    }, [triggerSaveToken, isFormLikeEditMode, tmpItem, updateItem]);
    const isAddingNewItem = allowAdddNew && !item.id && isDms && addItem;
    const isNewItem = allowAdddNew && !tmpItem.id && isDms && addItem;

    const pickerProps = isEdit && setState ? {
        columns, sourceColumns: controls?.sourceColumns,
        setState,
        FormulaColumnModal: controls?.FormulaColumnModal,
        CalculatedColumnModal: controls?.CalculatedColumnModal,
        parentHovered: cardHovered,
        setIsPickerOpen,
        triggerClassName: 'w-fit',
    } : null;

    const record = (
        // Cells grid: every card always lays its cells out as a CSS grid.
        // The class string carries chrome (rounded corners, bg) from the
        // legacy `subWrapperCompactView` key; `display: grid` is forced via
        // `subWrapperStyle` so it overrides any `display: flex` that themes
        // still ship in that key.
        <div
            className={`${theme.subWrapper} ${theme.subWrapperCompactView || ''} ${cardBorder ? (theme.cardBorder || 'border shadow') : ''} ${highlightClass} ${isSaving ? theme.formEditSavingAnimation : ''}${compactScope ? ` ${compactScope}` : ''}${reorder ? ` ${theme.reorderItem || ''}` : ''}`}
            style={subWrapperStyle}
            onMouseEnter={() => {
                setCardHovered(true);
                controls?.onCardMouseEnter?.(item);
            }}
            onMouseLeave={() => {
                if (!isPickerOpen) setCardHovered(false);
                controls?.onCardMouseLeave?.();
            }}
        >
            {
                visibleColumns.map((attr, i) => {
                    const fullIdx = pickerProps ? columns.findIndex(c => isEqualColumns(c, attr)) : -1;
                    const isLast = i === visibleColumns.length - 1;
                    const insertAtCurrent = fullIdx !== -1 ? fullIdx : 0;
                    const insertAtAfter = fullIdx !== -1 ? fullIdx + 1 : columns.length;

                    // Both axes are real grids in unified mode, so all four
                    // insertion points are always meaningful. Left/Top insert
                    // before this cell; Right/Bottom insert after the last
                    // cell only.
                    const pickerLeft = pickerProps ? (
                        <CardColumnPicker
                            insertAt={insertAtCurrent}
                            {...pickerProps}
                            triggerClassName="absolute top-0 bottom-0 left-0 -translate-x-1/2 flex items-center z-20 w-4"
                        />
                    ) : null;
                    const pickerRight = (pickerProps && isLast) ? (
                        <CardColumnPicker
                            insertAt={insertAtAfter}
                            {...pickerProps}
                            triggerClassName="absolute top-0 bottom-0 right-0 translate-x-1/2 flex items-center z-20 w-4"
                        />
                    ) : null;
                    const pickerTop = pickerProps ? (
                        <CardColumnPicker
                            insertAt={insertAtCurrent}
                            {...pickerProps}
                            triggerClassName="absolute left-0 right-0 top-0 -translate-y-1/2 h-4 z-20 flex items-center justify-center"
                        />
                    ) : null;
                    const pickerBottom = (pickerProps && isLast) ? (
                        <CardColumnPicker
                            insertAt={insertAtAfter}
                            {...pickerProps}
                            triggerClassName="absolute left-0 right-0 bottom-0 translate-y-1/2 h-4 z-20 flex items-center justify-center"
                        />
                    ) : null;
                    const clickPublishColumn = controls?.clickPublishColumn;
                    const onCardColumnClick = controls?.onCardColumnClick;
                    const attrKey = attr.normalName || attr.name;
                    const onColumnClick = (clickPublishColumn && onCardColumnClick && attrKey === clickPublishColumn)
                        ? attr.origin === 'static'
                            ? () => onCardColumnClick({ [attrKey]: attr.staticValue }, attrKey)
                            : () => onCardColumnClick(item, attrKey)
                        : undefined;

                    return (
                        <CardColumnField
                            key={attr.normalName || attr.name}
                            attr={attr}
                            theme={theme}
                            cellBorder={cellBorder}
                            cellsPadding={cellsPadding}
                            reverse={reverse}
                            // per-column override (additive): lets one cell deviate from the card's
                            // ambient layout — e.g. a full-width data_bar (needs `col`; `row` collapses
                            // it to content width) inside an otherwise row-aligned stats card.
                            headerValueLayout={attr.headerValueLayout || headerValueLayout}
                            headerWidth={headerWidth}
                            valueWidth={valueWidth}
                            allowAdddNew={allowAdddNew}
                            liveEdit={liveEdit}
                            isDms={isDms}
                            allowEdit={allowEdit}
                            tmpItem={tmpItem}
                            setTmpItem={setTmpItem}
                            isNewItem={isNewItem}
                            newItem={newItem}
                            setNewItem={setNewItem}
                            updateItem={updateItem}
                            addItem={addItem}
                            formatFunctions={formatFunctions}
                            controls={controls}
                            setState={setState}
                            isEdit={isEdit}
                            display={display}
                            pickerLeft={pickerLeft}
                            pickerRight={pickerRight}
                            pickerTop={pickerTop}
                            pickerBottom={pickerBottom}
                            onColumnClick={onColumnClick}
                        />
                    );
                })
            }

            {
                // One action row per record: [delete …] [cancel] [save]. Delete shows on an
                // existing row when `display.allowDelete` is set and the wrapper handed us a
                // removeItem (editable source); save/cancel keep their form-edit gate. Each
                // button picks its look by UI.Button activeStyle (primary / action / danger /
                // dangerSolid); a theme restyles those roles in its own button.styles.
                (() => {
                    const showSaveCancel = isFormLikeEditMode && !controls?.clickSaveActive;
                    const showDelete = allowDelete && item?.id && removeItem && !isNewItem;
                    if (!showSaveCancel && !showDelete) return null;
                    return (
                        <div className={theme.formEditButtonsWrapper}>
                            {showDelete ? (
                                confirmDelete ? (
                                    <>
                                        <Button activeStyle='dangerSolid'
                                                onClick={() => { setConfirmDelete(false); removeItem(item); }}>
                                            {`Confirm: ${deleteItemLabel || 'delete'}`}
                                        </Button>
                                        <Button activeStyle='action' onClick={() => setConfirmDelete(false)}>keep</Button>
                                    </>
                                ) : (
                                    <Button activeStyle='danger' onClick={() => setConfirmDelete(true)}>
                                        {deleteItemLabel || 'delete'}
                                    </Button>
                                )
                            ) : null}
                            {showSaveCancel ? (
                                <>
                                    <Button activeStyle='primary' onClick={() => updateItem(undefined, undefined, tmpItem)}>save</Button>
                                    <Button activeStyle='action' onClick={() => setTmpItem(item)}>cancel</Button>
                                </>
                            ) : null}
                        </div>
                    );
                })()
            }
            {
                isAddingNewItem && !display?.hideAddButton ? (
                    <div className={theme.formAddNewItemWrapper}>
                        <Button activeStyle='primary' onClick={() => addItem()}>{display?.addItemLabel || 'add'}</Button>
                    </div>
                ) : null
            }
        </div>
    )

    if (!reorder) return record;
    return (
        <div className={`${theme.reorderRow || ''} ${reorder.dragging ? (theme.reorderDragging || '') : ''} ${reorder.over ? (theme.reorderDropTarget || '') : ''}`}
             data-reorder-index={reorder.index}>
            <div className={theme.reorderControls}>
                <Button activeStyle='iconTool' aria-label='Move up' disabled={reorder.index === 0}
                        onClick={() => reorder.move(reorder.index - 1)}>
                    <Icon icon='ChevronUp' className='size-4' />
                </Button>
                <span className={theme.reorderHandle} role='button' tabIndex={-1} aria-label='Drag to reorder'
                      onPointerDown={reorder.startDrag}>
                    <Icon icon='GripVertical' className='size-4' />
                </span>
                <Button activeStyle='iconTool' aria-label='Move down' disabled={reorder.index === reorder.count - 1}
                        onClick={() => reorder.move(reorder.index + 1)}>
                    <Icon icon='ChevronDown' className='size-4' />
                </Button>
            </div>
            {record}
        </div>
    )
})

export default function Card ({
    allowEdit,
    updateItem, addItem, removeItem, isEdit,
    columns=[], data=[], display={}, controls={}, sourceInfo={}, setState,
    newItem, setNewItem, formatFunctions, activeStyle
}) {
    const { theme: themeFromContext = {dataCard: {}}} = React.useContext(ThemeContext) || {};
    const dataCardStyle = getComponentTheme(themeFromContext,'dataCard', activeStyle)
    const textSettingsStyle = getComponentTheme(themeFromContext, 'textSettings', 0)
    // textSettings provides typography defaults; dataCard wins on key conflicts.
    const theme = { ...textSettingsStyle, ...dataCardStyle }

    const [draggedCol, setDraggedCol] = useState(null);

    const {
        cardsGridSize, cardsGridGap, cardsGridPadding, cardsPadding, cardsBgColor, cardsVerticalAlign,
        cardsRadius, cardsBorderColor, cardsMinWidth, cardsAutoFit,
        cellsGridSize, cellsGridGap, cellsRowGap, cellsColumnGap, cellsRowHeight, cellsPadding,
        cellsVerticalAlign, cellsTracksTemplate, cellsRowsTemplate,
        cardBorder, cellBorder,
        allowAdddNew,
    } = display;
    // selectOnly: the column participates in the query (SELECT/GROUP BY — it must
    // keep show:true or the dataWrapper drops it from the grouping) but renders NO
    // cell. Without it, a hidden (hideHeader+hideValue) data column still occupies
    // a grid slot and shifts every later cell in multi-column cell grids.
    // addForm (per column): 'only' shows the column in the add form and not on saved records (a lookup that adds
    // the record), 'hide' leaves it out of the add form. When any column sets it, the add form lays its fields out
    // one per row instead of in the records' grid.
    const visibleColumns = useMemo(() => columns.filter(({show, selectOnly, addForm}) => show && !selectOnly && addForm !== 'only'), [columns]);
    const hasAddFormColumns = useMemo(() => columns.some(c => c.addForm === 'only' || c.addForm === 'hide'), [columns]);
    const addFormColumns = useMemo(() => hasAddFormColumns
        ? columns.filter(({show, selectOnly, addForm}) => show && !selectOnly && addForm !== 'hide')
        : visibleColumns, [columns, hasAddFormColumns, visibleColumns]);
    // Compact layout: '' (and so no container, no <style>) unless display.compactBelow is set.
    const compactScope = compactScopeName(useId());
    const compactCss = useMemo(
        () => resolveCompactCss({ scope: compactScope, display, columns: visibleColumns }),
        [compactScope, display, visibleColumns]);
    const cellsWithoutSpanLength = useMemo(() => visibleColumns.filter(({cellSpan}) => !cellSpan).length, [visibleColumns]);
    const hasRowSpan = useMemo(() => visibleColumns.some(c => c.cellRowSpan > 1), [visibleColumns]);
    const imageTopMargin = useMemo(() =>
        Math.max(
            ...visibleColumns
                .map(attr => (attr.isImg || attr.type === 'image') && !isNaN(attr.imageMargin) ? Math.abs(attr.imageMargin) : undefined)
                .filter(m=>m)),
        [visibleColumns]);

    // Cards grid (outer): records laid out across the section. Default 1
    // column → vertical stack. Vertical rhythm depends on the layout model:
    // v1 default fills the box (slack distributed BETWEEN card rows;
    // `cardsVerticalAlign: 'top'` packs); v2 default packs to the top so the
    // gap between cards is exactly `cardsGridGap` (`'stretch'` opts into
    // fill). Full model docs in Card.layout.js.
    const layoutModelV2 = isLayoutModelV2(theme);
    const packMode = resolveCardsPackMode({ cardsVerticalAlign, layoutModelV2 });
    const mainWrapperStyle = useMemo(
        () => resolveCardsGridStyle({
            display: { cardsGridSize, cardsGridGap, cardsGridPadding, cardsVerticalAlign, cardsMinWidth, cardsAutoFit },
            imageTopMargin, layoutModelV2,
        }),
        [cardsGridSize, cardsGridGap, cardsGridPadding, cardsVerticalAlign, cardsMinWidth, cardsAutoFit, imageTopMargin, layoutModelV2]);

    // Cells grid (inner, per-record): cells laid out across the card.
    // Default falls back to one cell per visible column. `display: grid` is
    // forced inline so it wins over any `display: flex` still shipped via
    // theme.subWrapperCompactView. Track sizing (cellsTracksTemplate /
    // per-column cellWidth first-wins walker) is documented in Card.layout.js.
    const gridTemplateColumns = useMemo(
        () => resolveCellTracks({ cellsTracksTemplate, cellsGridSize, cellsWithoutSpanLength, visibleColumns }),
        [cellsTracksTemplate, cellsGridSize, cellsWithoutSpanLength, visibleColumns]);

    const subWrapperStyle = useMemo(
        () => resolveCellsGridStyle({
            // cardsRadius/cardsBorderColor: the per-card surface chrome (tinted
            // filter panels) — resolveCellsGridStyle reads them; dropping them
            // from this pick silently un-borders every panel card.
            display: { cellsGridGap, cellsRowGap, cellsColumnGap, cellsRowHeight, cardsBgColor, cardsPadding, cellsVerticalAlign, cellsRowsTemplate, cardsRadius, cardsBorderColor },
            gridTemplateColumns, hasRowSpan,
        }),
        [gridTemplateColumns, cellsGridGap, cellsRowGap, cellsColumnGap, cardsBgColor, cardsPadding, cellsRowHeight, cellsVerticalAlign, cellsRowsTemplate, cardsRadius, cardsBorderColor, hasRowSpan]);

    // Reordering records by a rank column (`display.reorderBy`; lookup-field-row-reorder-owner-rows.md, part C).
    // Records show in rank order; a move renumbers the list 1..n and writes each record whose rank changed through
    // updateItem, so the server's rules apply per row (a row owner reorders only their own rows). Offered where the
    // record is editable: section edit mode, or a card with a column editable in view.
    const reorderBy = display?.reorderBy;
    const canReorder = !!(reorderBy && updateItem && (allowEdit || visibleColumns.some(c => c.allowEditInView)));
    const rankOf = useCallback(item => {
        const v = item?.[reorderBy];
        const n = Number(v && typeof v === 'object' ? (v.originalValue ?? v.value) : v);
        return Number.isFinite(n) ? n : Infinity;
    }, [reorderBy]);
    const orderedData = useMemo(() => reorderBy
        ? data.map((item, i) => [item, i]).sort((a, b) => (rankOf(a[0]) - rankOf(b[0])) || (a[1] - b[1])).map(([item]) => item)
        : data, [data, reorderBy, rankOf]);
    const rankColumn = useMemo(() => columns.find(c => c.name === reorderBy) || { name: reorderBy }, [columns, reorderBy]);
    const moveItem = useCallback((from, to) => {
        if (from === to || from == null || to == null || to < 0 || to >= orderedData.length) return;
        const next = [...orderedData];
        const [moved] = next.splice(from, 1);
        next.splice(to, 0, moved);
        next.forEach((item, i) => {
            if (item?.id != null && rankOf(item) !== i + 1) updateItem(i + 1, rankColumn, { ...item, [reorderBy]: i + 1 });
        });
    }, [orderedData, rankOf, updateItem, rankColumn, reorderBy]);
    const listRef = useRef(null);
    const [drag, setDrag] = useState(null); // { from, over }
    const dragRef = useRef(null);
    const startDrag = useCallback((from, e) => {
        e.preventDefault();
        dragRef.current = { from, over: from };
        setDrag(dragRef.current);
        const overAt = (y) => {
            const rows = [...(listRef.current?.querySelectorAll('[data-reorder-index]') || [])];
            for (const el of rows) {
                const r = el.getBoundingClientRect();
                if (y < r.top + r.height / 2) return +el.dataset.reorderIndex;
            }
            return rows.length ? +rows[rows.length - 1].dataset.reorderIndex : from;
        };
        const onMove = (ev) => {
            const over = overAt(ev.clientY);
            if (over !== dragRef.current?.over) { dragRef.current = { ...dragRef.current, over }; setDrag(dragRef.current); }
        };
        const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            const d = dragRef.current;
            dragRef.current = null;
            setDrag(null);
            if (d) moveItem(d.from, d.over);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    }, [moveItem]);

    // Reordering function
    function handleDrop(targetCol) {
        if (!draggedCol || isEqualColumns(draggedCol, targetCol)) return;

        setState(draft => {
            const newCols = [...draft.columns];
            const draggedIndex = newCols.findIndex(col => isEqualColumns(col, draggedCol));
            const targetIndex = newCols.findIndex(col => isEqualColumns(col, targetCol));
            const [removed] = newCols.splice(draggedIndex, 1);
            newCols.splice(targetIndex, 0, removed);
            draft.columns = newCols;
        });
    }

    return (
        <>
            {/*{*/}
            {/*    isEdit ? (*/}
            {/*        <div className="flex flex-wrap items-start gap-y-1 overflow-x-auto">*/}
            {/*            {*/}
            {/*                visibleColumns.map((attribute, i) => (*/}
            {/*                    <div*/}
            {/*                        key={`col-header-${i}`}*/}
            {/*                        className={theme.columnControlHeaderWrapper}*/}
            {/*                        draggable*/}
            {/*                        onDragStart={() => setDraggedCol(attribute)}*/}
            {/*                        onDragOver={e => e.preventDefault()}*/}
            {/*                        onDrop={() => handleDrop(attribute)}*/}
            {/*                    >*/}
            {/*                        <TableHeaderCell*/}
            {/*                            isEdit={isEdit}*/}
            {/*                            attribute={attribute}*/}
            {/*                            columns={columns}*/}
            {/*                            display={display} controls={controls} setState={setState}*/}
            {/*                            activeStyle={activeStyle}*/}
            {/*                        />*/}
            {/*                    </div>*/}
            {/*                ))*/}
            {/*            }*/}
            {/*        </div>*/}
            {/*    ) : null*/}
            {/*}*/}

            {/* Cards grid wrapper. Always a CSS grid; `display: grid` is also
                set inline by mainWrapperStyle so themes that didn't ship the
                `mainWrapperCompactView` key still render correctly. The
                edit-mode data-rhythm attribute exposes gap + pack mode for
                spacing diagnosis in devtools. */}
            {/* Compact layout: the cards wrapper becomes the query container, so the rules
                follow THIS Card's width, not the viewport's. */}
            {compactCss ? <style>{compactCss}</style> : null}
            <div
                ref={listRef}
                className={theme.mainWrapperCompactView || ''}
                style={compactCss ? { ...mainWrapperStyle, containerType: 'inline-size', containerName: compactScope } : mainWrapperStyle}
                {...(isEdit ? { 'data-rhythm': `${cardsGridGap ?? 0}/${packMode}` } : {})}
            >
                {
                    (allowAdddNew ? [...orderedData, newItem] : orderedData).map((item, i) => (
                        <RenderItem
                            key={item?.id ?? i}
                            theme={theme}
                            {...display}
                            display={display}
                            isDms={sourceInfo.isDms || sourceInfo.isEditable}
                            item={item} newItem={newItem} setNewItem={setNewItem}
                            addItem={addItem} updateItem={updateItem} removeItem={removeItem} allowEdit={allowEdit}
                            subWrapperStyle={hasAddFormColumns && i >= orderedData.length ? { ...subWrapperStyle, gridTemplateColumns: '1fr' } : subWrapperStyle}
                            compactScope={compactCss ? compactScope : undefined}
                            columns={columns}
                            visibleColumns={i >= orderedData.length ? addFormColumns : visibleColumns}
                            formatFunctions={formatFunctions}
                            controls={{...controls, sourceColumns: sourceInfo.columns, cardColumns: columns}}
                            setState={setState}
                            isEdit={isEdit}
                            reorder={canReorder && item?.id != null && i < orderedData.length ? {
                                index: i, count: orderedData.length,
                                move: (to) => moveItem(i, to),
                                startDrag: (e) => startDrag(i, e),
                                dragging: drag?.from === i,
                                over: drag != null && drag.over === i && drag.from !== i,
                            } : undefined}
                        />
                    ))
                }
            </div>
        </>
    )
}
