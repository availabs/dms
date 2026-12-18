import React from 'react'
import { MapControls } from './settings/controls.jsx'
import { lazyComponent } from '~/dms/packages/dms/src'
import { deriveMapShareVariables } from './map.pageVariables'

// Code-split: the map section (MapEditor internals + maplibre) loads only when
// a page actually has a Map section; this config (controls, metadata) stays
// eager. See planning/tasks/completed/bundle-split-initial-graph.md.
const MapSection = lazyComponent('section/Map', () => import('./index').then(m => ({ default: m.MapSection })))

const getData = async () => {
    return {}
}

export const componentFunctions = {
    providers: [
        {
            id: 'hover_publish',
            label: 'Hover: Publish Feature Value',
            description: 'On hover, publishes a feature field value to a page action param. Clears on hover end.',
            trigger: 'hover',
            args: [
                { key: 'layerId', label: 'Layer', type: 'select', options: { stateKey: 'interactionOptions.mapLayers' } },
                { key: 'field', label: 'Feature Field', type: 'input', inputType: 'text' },
            ],
        },
        {
            id: 'click_publish',
            label: 'Click: Publish Feature Value',
            description: 'On click, publishes a feature field value to a page action param.',
            trigger: 'click',
            args: [
                { key: 'layerId', label: 'Layer', type: 'select', options: { stateKey: 'interactionOptions.mapLayers' } },
                { key: 'field', label: 'Feature Field', type: 'input', inputType: 'text' },
            ],
        },
    ],
    subscribers: [
        {
            id: 'hover_highlight',
            label: 'Highlight Feature On Hover',
            description: 'Highlights matching features on the selected map layer when a shared hover action param changes.',
            trigger: 'action_param',
            args: [
                { key: 'layerId', label: 'Layer', type: 'select', options: { stateKey: 'interactionOptions.mapLayers' } },
                { key: 'field', label: 'Feature Field', type: 'input', inputType: 'text' },
            ],
        },
        {
            id: 'click_highlight',
            label: 'Highlight Feature On Click',
            description: 'Highlights matching features on the selected map layer when a shared click action param changes.',
            trigger: 'action_param',
            args: [
                { key: 'layerId', label: 'Layer', type: 'select', options: { stateKey: 'interactionOptions.mapLayers' } },
                { key: 'field', label: 'Feature Field', type: 'input', inputType: 'text' },
            ],
        },
        // Reload-driving (layer-materializing), unlike the visual highlight
        // subscribers above: one symbology layer per published variant, built
        // from any layer flagged `series-template`. Same published-entry shape
        // and `$self` key semantics as the graph's comparison_series subscriber,
        // so a publisher like ReportRouteList discovers/serves maps identically.
        {
            id: 'comparison_series',
            label: 'Comparison Series: Layer Per Variant',
            description: 'Materializes one map layer per variant read from a page action param, using the symbology layer marked "series-template".',
            trigger: 'action_param',
            args: [
                { key: 'labelKey', label: 'Label property', type: 'input' },
                { key: 'valueKey', label: 'Value / filter property', type: 'input' },
            ],
        },
    ],
};

export default {
    "name": 'Map',
    "type": 'Map',
    "variables": [],
    // Needed for QuickControls' edit-mode gate (isEdit && canEditSection &&
    // currentComponent?.useDataSource && ...) to render the Routes pill on a
    // self-bound Map card — see dynamic-report-nongraph-section-binding.md
    // item 1/7. Map doesn't go through the generic dataWrapper HOC the way
    // AVL Graph/Spreadsheet do (it manages its own state via useImmer and
    // calls its own onHandle), so this flag is purely a QuickControls gate
    // signal here, not a request for dataWrapper wiring.
    useDataSource: true,
    // keeps its own element-data shape and state: the section wrapper passes
    // element-data through unconverted, and the section menu takes this
    // section's settings API from its handle's `settingsAPI` (index.jsx)
    managesOwnState: true,
    // page variables a shareable map owns (`layers`, interactive searchParamKeys)
    derivePageVariables: deriveMapShareVariables,
    getData,
    componentFunctions,
    controls: MapControls,
    // Loads the code-split MapSection ahead of render (page loader).
    preload: () => MapSection.preload(),
    "EditComp": props => <MapSection {...props} isEdit={true} />,
    "ViewComp": props => <MapSection {...props} isEdit={false} />
}
