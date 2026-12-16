import React from 'react'
import { configMatcher, getActiveConfig } from './_utils'
import { defaultCheck, defaultCheckAuth } from './auth/routeGuard'
import Wrapper from './wrapper.jsx'

const DmsManager = (props) => {
	const {
		config,
		path = '',
		baseUrl,
		user,
		navigate,
		falcor,
		mode
	} = props

	// const location = useLocation()
  // React.useEffect(() => { console.log('DmsManager - user updated', user) },[user])
	// console.log('location dms-manager', location, baseUrl, path)
	// What the route components' `can` is judged on (auth/can.js): the grants of the rows this pattern's rules
	// name as owners, as DATA on the pattern's config (`authOwners: { 'ancestor:pattern': …, site: … }`).
	const { authOwners, subdomain: authSubdomain = '' } = props.config || {}
	function getActiveView(config, path, format, user, depth=0) {
		// add '' to params array to allow root (/) route  matching

		let activeConfigs = configMatcher(config,path)

		// get the component for the active config
		// or the default component
		return activeConfigs.map((activeConfig, i) => {
			const comp = activeConfig.type //|| DefaultComponent

			// get the wrapper for the config, or the default wrapper
			//console.log('activeConfig Action',activeConfig.action)


			// if there are children
			let children = []
			if(activeConfig.children) {
				children = getActiveView(
					activeConfig.children,
					path,
					format,
					user,
					depth+1,
				)
			}
			// JSX version: deprecated
			const stableKey = `${depth}-${activeConfig.path || ''}-${i}`
			return <Wrapper
				Component={comp}
				format={format}
				key={stableKey}
				{...activeConfig}
				children={children}
				authOwners={authOwners}
				authSubdomain={authSubdomain}
				user={user}
				mode={mode}
				falcor={falcor}
			/>

		})
	}

	if(!config) {
		return <div>No Route Match {path}</div>
	}

	const {
		check = defaultCheck,
		checkAuth = defaultCheckAuth,
	} = config

	React.useEffect(()=>{
		if(check) {
			let activeConfig = getActiveConfig(config.children, path, config.format)
			check( checkAuth, props, activeConfig, navigate, `${baseUrl}${path}` )
		}
	},[path, user])

	const RenderView = React.useMemo(() => {
		return getActiveView(config.children, path, config.format, user)
	}, [path, user])

	if(!RenderView) {
		return <div>No Route Match {path}</div>
	}

	// console.log('DMS Manager: render')
	return React.useMemo(() => (
		<>{RenderView}</>
	),[RenderView])
}

export default DmsManager
