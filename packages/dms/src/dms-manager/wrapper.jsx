import React, {useEffect} from 'react'
import { useLoaderData, useActionData,useSubmit, useLocation, useNavigate, useRevalidator } from "react-router";
import { getAttributes,filterParams, json2DmsForm, namesARow, pickItem } from './_utils'
import { dmsDataEditor, dmsDataLoader } from '../index'
import { useImmer } from 'use-immer';
import { can } from './auth/can.js'
import { getKind } from '../utils/type-utils.js'
import { isEqual, mergeWith } from "lodash-es"


//import { get } from "lodash-es"



export default function EditWrapper({ Component, format, options, params, user, falcor, mode, reqPermissions, authOwners, authSubdomain = '', ...props}) {

	const {app, type} = format;
	const attributes = getAttributes(format, options, 'edit')
	const submit = useSubmit();
	const { pathname, search, hash } = useLocation();
	const navigate = useNavigate();
	const { revalidate } = useRevalidator();
	const loaderResult = useLoaderData();
	const { data=[] } = loaderResult || {};
	const [ busy, setBusy ] = React.useState({updating: 0, loading: 0})
	let status = useActionData()
	const {defaultSort = (d) => d } = format


	// console.log('EditWrapper - data length', data.length)
	// useEffect(() => {console.log('edit wrapper on load')},[])
	// useEffect(()=> console.log('status change', status), [status])


	// which row this route shows, and no row at all for an address that names one that isn't there
	const [item, setItem] = useImmer(pickItem(data, params, format, defaultSort))
	// console.log('item: edit', item)
	useEffect(() => {
		let filteredItem = data.filter(d => filterParams(d,params,format))[0]
		const nextItem = filteredItem ?? data.find(d => d.id === 'no-access');
		if(!isEqual(item, nextItem) && nextItem){
			setItem(nextItem)
		} else if (!nextItem && namesARow(params, format) && item?.id) {
			// moved to an address that names no row: stop showing the previous one
			setItem({})
		}
	},[data,params])

	const updateAttribute = (attr, value, multi) => {
		if(multi) {
			setItem({...item, ...multi})
		} else {
			setItem({...item, [attr]: value })
		}
	}

	// const submitForm = () => {
	// 	submit(json2DmsForm(item), { method: "post", action: `${pathname}${search}` })
	// }

  const apiUpdate = async ({
    data,
    config = { format },
    requestType = '',
    newPath = `${pathname}${search}${hash}`
  }) => {
		setBusy((prevState) => { return {...prevState, updating: prevState.updating+1 }})
		if (import.meta.env.DEV) {
			const t = config?.format?.type || type;
			const a = config?.format?.app || app;
			//console.log(`[dms:wrapper] apiUpdate ${a}+${t} req=${requestType || 'save'} id=${data?.id || 'new'} path=${newPath} `);
		}

		// Snapshot before dmsDataEditor mutates data (it strips dms-format
		// attrs and replaces them with {ref,id} stubs). Without this, the
		// optimistic merge below would overwrite rich data with bare refs.
		const dataSnapshot = data.id === item.id ? structuredClone(data) : null

		let resData = null
		try {
			if(mode === 'ssr'){
				let res =  await fetch(`/dms_api`, { method:"POST", body: json2DmsForm(data,requestType,config,newPath) })
				resData = await res.json()
			} else {
				resData = await dmsDataEditor(falcor, config, data, requestType);
			}
		} finally {
			// a refused write (e.g. a delete the server judged) must not leave the page marked busy forever
			setBusy((prevState) => { return {...prevState, updating: prevState.updating-1 }})
		}

		// Dataset row edits (externalSource with view_id) are managed by the
		// dataWrapper's local state — skip revalidate to avoid re-running the
		// loader/preload on every keystroke during live editing.
		const isDatasetRowEdit = config?.format?.isDms && config?.format?.view_id && data.id;
		if (isDatasetRowEdit) {
			return resData;
		}

		const currentPath = `${pathname}${search}${hash}`
		if (newPath && newPath !== currentPath) {
			navigate(newPath)
    } else {
      // forces data load even if path is the same
      // which navigate does not
			revalidate()
		}

		// -- testing on update set item
		// -- this adds updateAttribute call to apiUpdate
		if(dataSnapshot) {
			try {
				// Array-valued fields (draft_sections, sections, draft_section_groups,
				// …) are REPLACEMENT values — a set of {id,ref} membership stubs, not
				// a nested structure meant to be deep-merged. Plain lodash `merge`
				// merges arrays BY INDEX: if this tab's own `item` (the merge target)
				// happens to still have MORE elements than `dataSnapshot` at this
				// exact moment (its own state simply hadn't caught up yet to a
				// concurrent edit from another client), every trailing element
				// beyond dataSnapshot's length is left untouched — i.e. resurrected
				// verbatim into the "merged" result, even though it was correctly
				// absent from what was just sent to the server. Found live
				// 2026-08-24: tab A removes a section (correctly reflected in both
				// tabs); tab B then adds a section, and the removed one reappears in
				// both tabs — traced to exactly this merge corrupting tab B's own
				// optimistic `item` state, which the very next `draft_sections` write
				// from tab B then persists. `mergeWith`'s array customizer replaces
				// any array wholesale with the source's array instead of index-
				// merging it, while still deep-merging plain-object fields normally
				// (preserving this snapshot's original purpose — see the comment
				// above `dataSnapshot`).
				setItem(draft => { mergeWith(draft, dataSnapshot, (_objValue, srcValue) => Array.isArray(srcValue) ? srcValue : undefined) })
			}
			catch(e) { /* Immer may reject deep merge of arrays — revalidate will reload */ }
		}

		if(!data.id) return resData; // return id if apiUpdate was used to create an entry.
		if(data.app !== app || data.type !== type) return; // if apiUpdate was used to manually update something, don't refresh.
	}

	const apiLoad = async (config, path) => {
		setBusy((prevState) => { return {...prevState, loading: prevState.loading+1 }})
		// if (import.meta.env.DEV) {
		// 	console.time(`[dms:wrapper] apiLoad ${config?.format?.app || app}+${config?.format?.type || type} path=${path || ''}`);
		// }
		let data = null
		if(mode === 'ssr'){
			let res =  await fetch(`/dms_api`, { method:"POST", body: json2DmsForm(data,'data',config, path||'/') })
			let resData = await res.json()
			data = resData?.data || []
		} else {
			data = await dmsDataLoader(falcor, config, path || '/')
		}
    setBusy((prevState) => { return { ...prevState, loading: prevState.loading - 1 } })
    // if (import.meta.env.DEV) {
    //  // console.log('got data', data)
		// 	console.timeEnd(`[dms:wrapper] apiLoad ${config?.format?.app || app}+${config?.format?.type || type} path=${path || ''}`);
		// }
		return data
	}

	// `can(op, row)`: may this user do this to a row of this route's kind? The server's answer, from the rule
	// the format declares for the kind and the owners' grants the pattern passed (auth/can.js). `op` is
	// 'read' | 'create' | 'edit' | 'delete' or a permission name; `row` is omitted for a create.
	const authRule = format?.rules?.[getKind(format?.type || '')]
	const boundCan = React.useCallback(
		(op, row) => can({ user, app, rule: authRule, owners: authOwners, subdomain: authSubdomain, op, row }).allow,
		[user, app, authRule, authOwners, authSubdomain])

	const EditComponent = React.useMemo(() => Component, [])
	const rendered = React.useMemo(() => (
		<EditComponent
			{...props}
			format={format}
			attributes={attributes}
			item={item}
			reqPermissions={reqPermissions}
			dataItems={data}
			busy={busy}
			params={params}
			apiUpdate={apiUpdate}
			apiLoad={apiLoad}
			can={boundCan}
			options={options}
			user={user}
			// -- I believe these are deprecated to apiLoad / apiUpdate / busy
			// -- submit={submitForm}
			updateAttribute={updateAttribute} // sectionGroup uses this. Without setting item, going into edit mode of a section shows old value
			falcor={falcor}
			// setItem={setItem}
		  // --status={status}

		/>
	// `user` too: on a cold load the route's data can land before AuthProvider has the real user
	// (the localStorage seed has only `public`), and without it the page kept the seed for good —
	// found on tenant hosts of the hub, where routes are built once (tenant-external-domains.md).
	),[data,item,user])

	if (!loaderResult) return null;
	return rendered;
}
