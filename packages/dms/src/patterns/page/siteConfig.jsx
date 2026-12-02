import React from "react";
import { useRouteError, redirect } from "react-router";
import { parseIfJSON } from "./pages/_utils";
import { initializePatternFormat } from "../../dms-manager/_utils";
import { preloadPageSections, findPageItem, pageSectionTypes, trimSectionsForView, keepShownPage } from "../../api/preloadSectionData.js";
import { linkPageTarget } from "./pages/_utils/linkPage.js";

// components
import cmsFormat from "./page.format.js";
import { CMSContext } from "./context";
import { isUserAuthed } from "../../utils/auth.js";
import UI from "../../ui";
import { ThemeContext, getPatternTheme, getComponentTheme } from "../../ui/useTheme.js";
import { MountContext } from "../../ui/mountContext.js";
import { registerWidget } from "../../ui/widgets";
import { registerComponents, preloadSectionComponents, getRegisteredComponents } from './components/sections/componentRegistry';
import { registerSectionMenuExtensions } from './components/sections/sectionMenuExtensions';
import { registerSectionHeaderExtensions } from './components/sections/sectionHeaderExtensions';
import { registerColumnType } from "../../ui/columnTypes";
import { registerFormatFunction } from "./components/sections/components/dataWrapper/utils/utils";
import { FilterControlCell } from "./components/sections/FilterControlCell";

// `filter_control` — a Card cell that hosts a viewer-facing filter control
// writing a page variable (see FilterControlCell.jsx for the column config).
// Registered here (module scope, once) because the cell needs the page
// pattern's contexts; the ui registry stays pattern-agnostic.
registerColumnType('filter_control', {
    name: 'Filter Control',
    EditComp: FilterControlCell,
    ViewComp: FilterControlCell,
    // the reader uses it: a Card holding one stays live on an islands page (Card.config.jsx cardServerStatic)
    interactive: true,
});
import SearchButton from "./components/search/index";
import DefaultMenu from "./components/userMenu";

// pages
import PageView from "./pages/view";
import ErrorPage from "./pages/error";
import { lazyComponent } from "../../utils/lazyComponent";

// Code-split: the page editor only loads for an edit route. See
// planning/tasks/completed/bundle-split-initial-graph.md.
const PageEdit = lazyComponent('page/PageEdit', () => import("./pages/edit"));

// Register page pattern widgets
registerWidget('UserMenu', { label: 'User Menu', component: DefaultMenu })
registerWidget('SearchButton', { label: 'Search Button', component: SearchButton })

const pagesConfig = ({
  app, type,
  siteType,
  baseUrl = "/",
  authPermissions,
  authBaseUrl = '/auth',
  themes = { default: {} },
  pattern,
  siteRootPaths = [],
  datasources,
  sitePatterns = [],
  subdomain = '',
  dmsEnvs = [],
  dmsEnvById = {},
  site,
  pgEnv,
  API_HOST,
  DAMA_HOST,
  ssrCollect,
  // false for a pattern type that reuses this config without the page editor
  // (e.g. dms-template's qa type); hides the view↔edit toggle in the user menu.
  hasEditor = true,
  // the site's plugin activations (plugins/registries.js activationsOf): which plugins' section types to offer
  pluginActivations = {},
  ...rest
}) => {
  const theme = getPatternTheme(themes, pattern, ssrCollect)

  // Which mount this route set serves, for resolving site-absolute authored link
  // values (utils/mountPath.js). Built once per config — NOT inline in the
  // provider — so its identity is stable across renders, the same reason
  // App.jsx memoizes dmsConfig/pgEnvs.
  const mountContextValue = { baseUrl, siteRootPaths }

  // Auto-register theme-provided page components
  if (theme.pageComponents) {
    const comps = theme.pageComponents
    if (Array.isArray(comps)) {
      const obj = {}
      comps.forEach(c => { obj[c.key || c.name] = c })
      registerComponents(obj)
    } else {
      registerComponents(comps)
    }
  }

  // Auto-register theme-provided column types. Themes ship a declarative
  // { name: { EditComp, ViewComp, cardHints? } } map; collisions override
  // built-ins silently (themes are trusted code).
  if (theme.columnTypes) {
    Object.entries(theme.columnTypes).forEach(([k, v]) => registerColumnType(k, v))
  }

  // Auto-register theme-provided format functions. A theme ships
  // { name: fn | { fn, label, preserveSpaces } }; each appears in the Card /
  // Spreadsheet Format control and is applied to filter-control / multiselect
  // option labels (ConditionValueInput). Mirrors theme.columnTypes just above;
  // see dataWrapper/utils/utils.jsx for the registry.
  if (theme.formatFunctions) {
    Object.entries(theme.formatFunctions).forEach(([name, def]) =>
      registerFormatFunction(
        name,
        typeof def === 'function' ? def : def.fn,
        typeof def === 'function' ? {} : def,
      ))
  }

  // Auto-register theme-provided section-menu extensions — additional
  // item-groups (e.g. a domain-specific "Measure" picker) contributed to a
  // specific ComponentRegistry component's settings menu. Keyed by component
  // `name` (e.g. "AVL Graph"), value is a builder function or array of them.
  // See sectionMenuExtensions.js / sectionMenu.jsx.
  if (theme.sectionMenuExtensions) {
    Object.entries(theme.sectionMenuExtensions).forEach(([componentName, builders]) =>
      registerSectionMenuExtensions(componentName, builders))
  }

  // Auto-register theme-provided section-header extensions — inline content
  // (e.g. a domain-specific "Quick Controls" row) rendered directly in a
  // specific ComponentRegistry component's header band. Keyed by component
  // `name` (e.g. "AVL Graph"), value is a builder function or array of them.
  // See sectionHeaderExtensions.js / section.jsx.
  if (theme.sectionHeaderExtensions) {
    Object.entries(theme.sectionHeaderExtensions).forEach(([componentName, builders]) =>
      registerSectionHeaderExtensions(componentName, builders))
  }

  baseUrl = baseUrl === "/" ? "" : baseUrl;
  const format = initializePatternFormat(cmsFormat, app, type);
  if(pattern?.additionalSectionAttributes?.length){
      const componentFormat = (format.registerFormats || [])
        .find(f => f.type.includes('component') || f.type.includes('cms-section'));
      if (componentFormat) {
        componentFormat.attributes.push(...pattern.additionalSectionAttributes);
      }
  }

// console.log("Page::siteConfig", datasources, rest);

  const patternFilters = parseIfJSON(pattern?.filters, []);
  const preloadEnabled = pattern?.preload_data === true;
  // const rightMenuWithSearch = rightMenu; // for live site
  return {
    siteType,
    format: format,
    // Runs in the route loader after the page's rows load. Starts fetching the
    // code-split chunks of the page's section types (Map, Graph, …) as early as
    // they're known — but does NOT wait for them: awaiting put a chunk download
    // in front of the whole page's first render, including sections (the hero)
    // that don't need it. A lazy section shows its Suspense fallback until its
    // chunk lands. See boot-chain-fewer-serial-hops.md (and
    // bundle-split-initial-graph.md for the chunks themselves).
    // `reload`: the loader is re-reading a page that is already on screen (dmsPageFactory). Its sections have
    // their rows, or are fetching them: preloading again ran every section's queries a second time (twice on
    // a first visit, once sync's bootstrap and delta land) for rows nothing read. The editor still preloads.
    // See section-data-query-repeats.md. `shown` is the loader data on screen for such a reload: when the page
    // and its sections were not saved since, the page keeps it (keepShownPage); skipping the preload alone
    // handed every section its settings without rows, and the sections dropped the rows they had. When they
    // were saved, the reload preloads like a first load. See page-reload-keeps-sections.md.
    preload: async (falcor, data, request, params, { reload = false, shown = null } = {}) => {
      const raw = params?.['*'] || '';
      const isEdit = raw.startsWith('edit/');
      const slug = isEdit ? raw.slice('edit/'.length) : raw;
      // a link page (`nav_link`) has no content: answer its own URL with a redirect, from the server as a 302,
      // instead of rendering an empty page that redirects once the whole site has loaded in the browser
      const linkTo = isEdit ? null : linkPageTarget(data, slug, request.url);
      if (linkTo) throw redirect(linkTo);
      if (reload && !isEdit) {
        const kept = keepShownPage(data, shown, slug);
        if (kept) return kept;
      }
      preloadSectionComponents(pageSectionTypes(findPageItem(data, slug)));
      // the registry tells the preload which section types fetch before render (preloadData) and how;
      // draft sections only show in the editor
      const components = getRegisteredComponents();
      const loaded = preloadEnabled
        ? await preloadPageSections(falcor, data, request.url, patternFilters, slug, components, { drafts: isEdit })
        : data;
      // a view page's data goes into its HTML: each section type leaves out what only its editor
      // reads (after the preload, which builds requests from the full settings)
      return isEdit ? loaded : trimSectionsForView(loaded, slug, components);
    },
    baseUrl,
    API_HOST,
    children: [
      {
        type: ({children, falcor, user, apiLoad, ...props}) => {

          return (
            <CMSContext.Provider value={{
              app, type,
              siteType,
              API_HOST,
              fileUploadInfo: {
                DAMA_HOST,
                pgEnv,
                directory: `img/${ app }+${ type }`,
                id: `${ app }+${ type }|${ pgEnv }`
              },
              baseUrl,
              pgEnv,
              datasources,
              sitePatterns,
              subdomain,
              apiLoad,
              user,
              falcor,
              patternFilters: [...patternFilters, {id: 'user_id_default_filter', searchKey: 'user_id', values: user?.id}],
              authPermissions,
              authBaseUrl,
              hasEditor,
              pluginActivations,
              // this pattern's own row (e.g. for a pattern type's onPagePublish)
              pattern,
              isUserAuthed: (reqPermissions, customAuthPermissions) => {
                if (!customAuthPermissions) {
                  return isUserAuthed({ user, authPermissions, reqPermissions });
                }
                // Merge page-level overrides onto inherited (pattern-level) permissions.
                // [] means "disabled" → strip from inherited; non-empty means "add/replace".
                const mergedUsers = { ...(authPermissions?.users || {}) };
                const mergedGroups = { ...(authPermissions?.groups || {}) };
                Object.entries(customAuthPermissions.users || {}).forEach(([id, perms]) => {
                  if (perms.length === 0) delete mergedUsers[id];
                  else mergedUsers[id] = perms;
                });
                Object.entries(customAuthPermissions.groups || {}).forEach(([name, perms]) => {
                  if (perms.length === 0) delete mergedGroups[name];
                  else mergedGroups[name] = perms;
                });
                return isUserAuthed({ user, authPermissions: { users: mergedUsers, groups: mergedGroups }, reqPermissions });
              }
            }}>
              <ThemeContext.Provider value={{theme, UI, getComponentTheme}}>
                <MountContext.Provider value={mountContextValue}>
                  {children}
                </MountContext.Provider>
              </ThemeContext.Provider>
            </CMSContext.Provider>
          )
        },
        action: "list",
        path: "/*",
        authPermissions, // passed down from dmsSiteFactory. these are saved authorisations in patterns.
        filter: {
          attributes: [
            "title", "index", "authPermissions", "url_slug","parent",
            "published", "description", "icon", "navOptions", "hide_in_nav", "nav_link",
            // needed when no page is registered at / and we're picking 0th page as /
            "sections", "section_groups"
            // No draft_sections / draft_section_groups: only the editor shows them, and the edit
            // route's own request reads the page's whole data. Listing them here put every page
            // view's drafts into its loader data (page-hydration-payload.md).
          ],
        },
        children: [
          {
            type: (props) => <PageEdit {...props} />,
            path: "edit/*",
            action: "edit",
            authPermissions,
            reqPermissions: [
                'create-page',
                'edit-page',
                'edit-page-permissions',
                'publish-page'
            ]
          },
          {
            type: (props) => <PageView {...props} />,
            path: "/*",
            filter: {
              attributes: [
                  'title','index','filters','authPermissions','url_slug','parent','published',
                  'hide_in_nav','nav_link','sections',  'section_groups',  'sidebar', 'sidebarHideInView', 'navOptions','theme'
              ]
            },
            action: 'view',
            // Islands opt-in (static-html-islands.md): with DMS_ISLANDS on, this route's view pages are served
            // by render/islands as static HTML with islands. The core reads the key, never the pattern type.
            islandsView: 'page-view',
            authPermissions,
            reqPermissions: ['view-page']
          },
        ],
      },
    ],
    errorElement: (props) => {
      let error = useRouteError();
      console.log('page pattern - siteconfig -error element', error)
      return (
        <ThemeContext.Provider value={{ theme, UI }}>
          <ErrorPage baseUrl={baseUrl} />
        </ThemeContext.Provider>
      );
    },
  };
};

export default [pagesConfig];
