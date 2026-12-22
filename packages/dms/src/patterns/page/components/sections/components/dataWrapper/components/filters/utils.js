import {uniq} from "lodash-es";
export const isJson = (str)  => {
    try {
        JSON.parse(str);
    } catch (e) {
        return false;
    }
    return true;
}
// applies data->> and AS on a column name
export const formattedAttributeStr = (col, isDms, isCalculatedCol) => isCalculatedCol ? col : isDms ? `data->>'${col}' as ${col.toLowerCase()}` : col;

export const getData = async ({format, apiLoad,
                                  // length,
                                  reqName, refName, rawName, allAttributes, filterBy={}, limit, orderBy}) =>{
    const prependWithDistinct = !reqName.toLowerCase().startsWith('distinct');
    const appendWithAS = !reqName.toLowerCase().includes(' as ');
    const mappedAttributeName = `${prependWithDistinct ? `distinct ` : ``}${reqName}${appendWithAS ? ` as ${reqName}` : ``}` // to get uniq values

    const {name, display, meta_lookup} = allAttributes.find(attr => attr.name === reqName || attr.name === rawName) || {};
    const meta = ['meta-variable', 'geoid-variable', 'meta'].includes(display) && meta_lookup ? {[name]: meta_lookup} : {};

    const length = await getLength({
        format, apiLoad,
        groupBy: [refName],
        filterBy
    });
    const fromIndex = 0;
    const toIndex = limit ? Math.min(limit - 1, length - 1) : length - 1;
    const children = [{
        type: () => {
        },
        action: 'uda',
        path: '/',
        filter: {
            fromIndex: fromIndex,
            toIndex: toIndex,
            options: JSON.stringify({
                ...filterBy,
                // exclude: {[attribute]: ['null']},
                // optional: order options by an aggregate (e.g. {'sum(aadt)':'desc'}) instead of the
                // default client-side alphabetical sort — set per-column via column.optionOrderBy.
                // Needs an explicit GROUP BY (the default option query is SELECT DISTINCT, under which
                // an aggregate ORDER BY is invalid → "not under aggregate function / not in GROUP BY").
                ...(orderBy && Object.keys(orderBy).length ? { orderBy, groupBy: [refName] } : {}),
                meta,
                keepOriginalValues: true
            }),
            attributes: [mappedAttributeName],
            stopFullDataLoad: true
        },
    }]
    const data = await apiLoad({
        app: format.app,
        type: format.type,
        format,
        attributes: [mappedAttributeName],
        children
    });
    // console.log('debug filters data:', attribute, mappedAttributeName, data)
    return data.map(row => ({[reqName]: row[mappedAttributeName]}));
}

export const getLength = async ({format, apiLoad, groupBy= [], filterBy}) =>{
    const finalAttributes = isJson(format?.config) ? (format.config?.attributes || []) :
        (JSON.parse(format?.config || '{}')?.attributes || format?.metadata?.columns || []);

    const children = [{
        type: () => {
        },
        action: 'udaLength',
        path: '/',
        filter: {options: JSON.stringify({...filterBy, groupBy})},
    }]
    return await apiLoad({
        app: format.app,
        type: format.type,
        format,
        attributes: finalAttributes,
        children
    });
}
export const isCalculatedCol = (col, attributes) => {
    const attr = (attributes || []).find(attr => attr.name === col);
    if(!attr) return false;
    return attr.display === 'calculated' || attr.type === 'calculated' || attr.origin === 'calculated-column';
}

// The column list ConditionValueInput resolves filter leaves against: the section's own
// columns first (its display config — a calculated `<sql> as <alias>` column exists ONLY
// there, and the main query resolves leaves the same way, see buildUdaConfig's
// getFilterColumn), then any source column the section doesn't carry. Passing just the source
// schema left a calc-column leaf unresolved, so every sibling filter's option list sent it
// verbatim (`<sql> as <alias> = ANY(...)` → "syntax error at or near as") and came back empty.
export const filterConditionColumns = (sectionColumns = [], sourceColumns = []) => {
    const names = new Set(sectionColumns.map(c => c.name));
    return [...sectionColumns, ...sourceColumns.filter(c => !names.has(c.name))];
}

export const isSystemCol = (col, attributes) => {
    const attr = (attributes || []).find(attr => attr.name === col);
    if(!attr) return false;
    return attr.systemCol;
}

export const parseIfJson = value => {
    try {
        return JSON.parse(value)
    }catch (e){
        return value;
    }
}

export const getFilters = (columns= []) => columns.reduce((acc, column) => {
    // returns internal and external values, regardless of operation type. it is assumed to be the same for a column.
    if (!Array.isArray(column.filters)) return acc;

    const values = (column.filters).reduce((acc, f) => [...acc, ...(f.values || [])], []);
    acc[column.name] = uniq(values);
    return acc;
}, {});

export const getNormalFilters = (columns= []) => columns.reduce((acc, column) => {
    if (!Array.isArray(column.filters)) return acc;

    const values = (column.filters).reduce((acc, f) => [...acc, ...(f.values || [])], []);
    acc.push({column: column.name, values: uniq(values)}); // a normal column can have any number of filters
    return acc;
}, []);

export const getDataToTrack = columns => columns.map(({name, display_name, customName, internalFilter, externalFilter}) => ({name, display_name, customName, internalFilter, externalFilter}))

export const convertToUrlParams = (obj, delimiter) => {
    const params = new URLSearchParams();

    Object.keys(obj).forEach(column => {
        const values = obj[column];
        params.append(column, values.filter(v => Array.isArray(v) ? v.length : v).join(delimiter));
    });

    return params.toString();
};
// ─── A filter control's fixed option list, as text ──────────────────────────
// The control's settings edit `column.options` ([{ value, label, group }]) as one option
// per line, `value | label | group`: label defaults to the value, and group (optional)
// captions the options listed together under it. A spreadsheet's three columns paste
// straight in (tabs are read as separators too).
export const parseOptionLines = (text) =>
    String(text || '').split('\n')
        .map(line => line.split(/\s*[|\t]\s*/).map(part => part.trim()))
        .filter(([value]) => value !== undefined && value !== '')
        .map(([value, label, group]) => ({ value, label: label || value, ...(group ? { group } : {}) }));

export const formatOptionLines = (options) =>
    (Array.isArray(options) ? options : [])
        .map(o => {
            const value = o?.value ?? o;
            const label = o?.label ?? value;
            return o?.group ? `${value} | ${label} | ${o.group}` : String(label) === String(value) ? `${value}` : `${value} | ${label}`;
        })
        .join('\n');
