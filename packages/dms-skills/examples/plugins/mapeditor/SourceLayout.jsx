import React, {useContext, useEffect, useMemo} from 'react';

import { MapEditorContext } from './context'
import { ThemeContext } from "~/dms/packages/dms/src"
import { sourceLayoutTheme } from "./SourceLayout.theme"

import { Link, useParams } from 'react-router'
import { get } from 'lodash-es'


const SourcesLayout = ({children, fullWidth, hideBreadcrumbs, isListAll }) => {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...sourceLayoutTheme, ...(theme?.mapeditor?.sourceLayout || {}) };
  return (

    <div className={t.container}>
      <div className={`${fullWidth ? '' : t.innerConstrained} ${t.inner}`}>
        {hideBreadcrumbs ? '' :  <div className={t.breadcrumbsWrapper}>
          <Breadcrumbs fullWidth={fullWidth} isListAll={isListAll} />
        </div> }
        <div className={t.content}>
          {children}
        </div>
      </div>
    </div>
  )
}

export const Header = ({baseUrl=''}) => {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { NavigableMenu, Icon } = UI;
  const t = { ...sourceLayoutTheme, ...(theme?.mapeditor?.sourceLayout || {}) };

  return (
    <div className={t.header}>
      <div className={t.headerMenu}>
        <NavigableMenu
          showTitle={false}
          config={[
            { type: 'link', name: 'Sources', path: `${baseUrl}/` },
            { type: 'link', name: 'Map Editor', path: `${baseUrl}/mapeditor` },
            { type: 'link', name: 'Activity', path: `${baseUrl}/tasks` },
            { type: 'link', name: 'Upload', path: `${baseUrl}/create/source` },
            { type: 'link', name: 'Schedule Tasks', path: `${baseUrl}/schedules` },
          ]}
        >
          <div className={t.headerButton}>
            <div className={t.headerTitle}> Data Manager</div>
            <Icon icon={t.headerCaretIcon} className={t.headerCaret}/>
          </div>
        </NavigableMenu>
      </div>

    </div>
  )
}

export const DataManagerHeader = () => {
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { NavigableMenu, Icon } = UI;
  const t = { ...sourceLayoutTheme, ...(theme?.mapeditor?.sourceLayout || {}) };
  // const { pgEnv } = React.useContext(MapEditorContext)
  // const baseUrl = '/'
  const { baseUrl='/', user={}} = {}

  return (
    <div className={t.dataManagerHeader}>
      { user?.authLevel >= 5 ?
        (
          <div className={t.dataManagerHeaderMenu}>
            <NavigableMenu
              showTitle={false}
              config={[
                { type: 'link', name: 'Add New Datasource', path: `${baseUrl}/create/source` },
              ]}
            >
              <div className={t.dataManagerHeaderButton}>
                <div className={t.dataManagerHeaderTitle}> Data Manager</div>
                <Icon icon={t.headerCaretIcon} className={t.dataManagerHeaderCaret}/>

              </div>
            </NavigableMenu>
          </div>
        )
        : <div/>
      }
    </div>
  )
}


export default SourcesLayout

const Breadcrumbs =  ({fullWidth, isListAll}) => {
  const { sourceId, page, cat1, cat2} = useParams()
  const { pgEnv, baseUrl, falcor , falcorCache } = React.useContext(MapEditorContext)
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Icon } = UI;
  const t = { ...sourceLayoutTheme, ...(theme?.mapeditor?.sourceLayout || {}) };

  // console.log('BreadCrumbs', baseUrl)

  useEffect(() => {
    async function fetchData () {
      return sourceId ? await falcor.get(
        [
          "uda", pgEnv, "sources", "byId", sourceId,
          ["categories", "name", "data_type"]
        ]
      ) : Promise.resolve({})
    }
    fetchData()
  }, [falcor, sourceId, pgEnv])

  const pages = useMemo(() => {
    let attr = get(falcorCache, ["uda", pgEnv, "sources", "byId", sourceId], {})
    /*if(!get(attr, 'categories[0]', false)) {
      return [{name:'',to:''}]
    }*/

    let catList = get(attr ,'categories[0]', false) || [cat1,cat2].filter(d => d)

    // console.log('BreadCrumbs', catList, cat1, cat2, get(attr ,'categories[0]', false))

    let cats = typeof catList !== 'object' ? []
      : catList.map((d,i) => {
        return {
          name: d,
          href: `${baseUrl}${isListAll ? '/listall' : ''}/cat/${i > 0 ? catList[i-1] + '/' : ''}${d}`        }
      })
    cats.push({name:attr.name})
    return cats

  },[falcorCache,sourceId,pgEnv, cat1, cat2, baseUrl])

  return (
    <nav className={t.breadcrumbNav} aria-label="Breadcrumb">
      <ol className={`${fullWidth ? t.breadcrumbListFull : t.breadcrumbListConstrained} ${t.breadcrumbList}`}>
        <li className={t.breadcrumbItem}>
          <div className={t.breadcrumbItemInner}>
            <Link to={`${baseUrl || '/'}${isListAll ? `/listall` : ``}`} className={t.breadcrumbHomeLink}>
              <Icon icon={t.breadcrumbHomeIcon} className={t.breadcrumbHomeIconClass} />
              <span className={t.srOnly}>Data Sources</span>
            </Link>
          </div>
        </li>
        {pages.map((page,i) => (
          <li key={i} className={t.breadcrumbItem}>
            <div className={t.breadcrumbItemInner}>
              <Icon icon={t.breadcrumbSeparatorIcon} className={t.breadcrumbSeparator} />
              {page.href ?
                <Link
                  to={page.href}
                  className={t.breadcrumbLink}
                  aria-current={page.current ? 'page' : undefined}
                >
                  {page.name}
                </Link> :
                <div
                  className={t.breadcrumbLink}
                  aria-current={page.current ? 'page' : undefined}
                >
                  {page.name}
                </div>
              }
            </div>
          </li>
        ))}
      </ol>
    </nav>
  )
}
