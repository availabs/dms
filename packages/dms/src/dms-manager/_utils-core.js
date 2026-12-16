import { matchRoutes } from 'react-router'
import { cloneDeep } from 'lodash-es'


export function configMatcher (config, path ) {
	// matchRoutes picks best from all available routes in config
	const matches = matchRoutes(config.map(d => ({path:d.path, ...d})), {pathname:path}) || []

	// hash matches by route path
	let matchHash = matches.reduce((out,c) => {
		out[c.route.path] = c
		return out
	},{})

	// return fitlered configs for best matches
	// and add extracted params from matchRoutes
	return config.filter((d,i) => {
		let match = matchHash?.[d.path] || false
		if(match){
			d.params = match.params
		}
		return match
	})
}

export function getActiveConfig (config=[], path='/', depth = 0) {

	let configs = cloneDeep(configMatcher(config,path, depth))

	let childConfigs = configs
		.reduce((out,conf) => {
			let childConf = conf.children?.length ? getActiveConfig(conf.children, path, depth+1) : [];
			if(childConf.length) {
				return [...out, ...childConf]
			}
			return out
		},[])

    //console.log(childConfigs)

	return [...configs,...childConfigs]
}


export function filterParams (data, params,format) {
	// filter data that has params
	// in params objects

	// let one attribute match wildcard *
	let wildKey = format?.attributes?.reduce((out,attr) => {
		if(attr.matchWildcard){
			out = attr.key
		}
		return out
	},'') || ''

	//console.log('filterParams', data, params, wildKey)

	let filter = false
	Object.keys(params).forEach(k => {
		if(data[k] == params[k] || (Boolean(data[wildKey]) && data[wildKey] === params['*'])) {
			filter = true
		} else if (k === '*' && !params[k] && wildKey) {
			// Root URL (empty slug): no wildKey match possible.
			// Fall back to the default page (index 0, no parent) — mirrors server defaultSearch.
			filter = !data.parent && (data.index == 0)
		} else {
			filter = false
		}
	})

	if(params['id'] == data['id']) {
		return true
	}

	return filter
}

/**
 * Whether the address names ONE row: the format matches an attribute against the rest of the path
 * (`matchWildcard`, a page's url_slug) and the path has a rest.
 */
export function namesARow (params, format) {
	return Boolean(params?.['*']) && (format?.attributes || []).some(attr => attr.matchWildcard)
}

/**
 * The row a route shows, from its loaded rows and the address (dms-manager/wrapper.jsx):
 *   - the row the address matches (filterParams), in the format's default order
 *   - else the `no-access` stub: there are rows here the user may not read
 *   - else, when the address names a row and none matches, NO row (`{}`): a page that does not exist.
 *     It used to be the first row, so every made-up address showed the site's first page
 *   - else the first row (a route whose address names nothing, like the admin's site row)
 */
export function pickItem (data = [], params = {}, format, defaultSort = d => d) {
	return defaultSort(data).filter(d => filterParams(d, params, format))[0]
		|| data.find(d => d.id === 'no-access')
		|| (namesARow(params, format) ? {} : (data[0] || {}))
}
