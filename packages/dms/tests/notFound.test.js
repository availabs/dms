// What an address that leads nowhere gets (planning: starter-first-hour-fixes.md, section B):
//   - inside a pattern whose rows are named by the address (a page's url_slug): no row, not the first one
//     (dms-manager pickItem), which the page view turns into "This page does not exist" + HTTP 404
//   - where no pattern owns the address: the site-level routes (render/fallbackRoutes.js): the not-found page
//     with HTTP 404, or the setup form while there is no site
//   - how a component tells the server render its status (utils/requestScope.js setResponseStatus)
import { describe, it, expect, afterEach } from 'vitest'
import { pickItem, namesARow } from '../src/dms-manager/_utils-core.js'
import { fallbackRoutes, siteStateOf } from '../src/render/fallbackRoutes.js'
import { setRequestScopeProvider, setResponseStatus } from '../src/utils/requestScope.js'

const PAGE_FORMAT = { attributes: [{ key: 'title' }, { key: 'url_slug', matchWildcard: true }] }
const SITE_FORMAT = { attributes: [{ key: 'site_name' }] }
const home = { id: 1, title: 'Home', url_slug: 'home', index: 0 }
const about = { id: 2, title: 'About', url_slug: 'about', index: 1 }
const deep = { id: 3, title: 'Annex', url_slug: 'plans/2024/annex', index: 2 }
const PAGES = [home, about, deep]

describe('pickItem: the page an address shows', () => {
    it('the page whose slug the address names, nested slugs included', () => {
        expect(pickItem(PAGES, { '*': 'about' }, PAGE_FORMAT)).toBe(about)
        expect(pickItem(PAGES, { '*': 'plans/2024/annex' }, PAGE_FORMAT)).toBe(deep)
    })
    it('the root address: the first top-level page', () => {
        expect(pickItem(PAGES, { '*': '' }, PAGE_FORMAT)).toBe(home)
    })
    it('a made-up address: no page, not the first one', () => {
        expect(pickItem(PAGES, { '*': 'no/such/page' }, PAGE_FORMAT)).toEqual({})
        expect(pickItem(PAGES, { '*': 'abou' }, PAGE_FORMAT)).toEqual({})
    })
    it('a made-up address in a pattern with no pages yet: no page', () => {
        expect(pickItem([], { '*': 'anything' }, PAGE_FORMAT)).toEqual({})
    })
    it('rows the user may not read: the no-access stub, whatever the address', () => {
        const stub = { id: 'no-access' }
        expect(pickItem([stub], { '*': 'about' }, PAGE_FORMAT)).toBe(stub)
        expect(pickItem([stub], { '*': 'no/such/page' }, PAGE_FORMAT)).toBe(stub)
    })
    it('a row named by id', () => {
        expect(pickItem(PAGES, { id: 2 }, PAGE_FORMAT)).toBe(about)
    })
    it('a format whose rows the address does not name keeps the first row (the admin\'s site row)', () => {
        const site = { id: 9, site_name: 'A site' }
        expect(pickItem([site], { '*': 'settings/storage' }, SITE_FORMAT)).toBe(site)
        expect(pickItem([site], {}, SITE_FORMAT)).toBe(site)
        expect(pickItem([], {}, SITE_FORMAT)).toEqual({})
    })
    it('uses the format\'s own order when several rows match', () => {
        const a = { id: 1, url_slug: 'x', index: 5 }, b = { id: 2, url_slug: 'x', index: 1 }
        const byIndex = rows => [...rows].sort((p, q) => p.index - q.index)
        expect(pickItem([a, b], { '*': 'x' }, PAGE_FORMAT, byIndex)).toBe(b)
    })
})

describe('namesARow', () => {
    it('only when the format matches the rest of the path and there is one', () => {
        expect(namesARow({ '*': 'about' }, PAGE_FORMAT)).toBe(true)
        expect(namesARow({ '*': '' }, PAGE_FORMAT)).toBe(false)
        expect(namesARow({}, PAGE_FORMAT)).toBe(false)
        expect(namesARow({ '*': 'about' }, SITE_FORMAT)).toBe(false)
    })
})

const request = path => ({ request: new Request(`http://site.test${path}`) })
const catchAll = routes => routes.find(r => r.path === '/*')

describe('fallbackRoutes: an address no pattern owns', () => {
    it('siteStateOf: an empty list is "no site", anything unloaded is unknown', () => {
        expect(siteStateOf([])).toBe('none')
        expect(siteStateOf([{ id: 1 }])).toBe('exists')
        expect(siteStateOf(null)).toBe('unknown')
        expect(siteStateOf(undefined)).toBe('unknown')
    })
    it('a site exists: the not-found page, answered 404', () => {
        const route = catchAll(fallbackRoutes({ siteState: 'exists' }))
        const res = route.loader(request('/no/such/page'))
        expect(res.init?.status).toBe(404)
        expect(typeof route.Component).toBe('function')
    })
    it('not known yet: the not-found page, never the setup form', () => {
        const res = catchAll(fallbackRoutes({ siteState: 'unknown' })).loader(request('/x'))
        expect(res.init?.status).toBe(404)
    })
    it('no site yet: every address redirects to the setup form', () => {
        const route = catchAll(fallbackRoutes({ siteState: 'none', adminPath: '/list' }))
        for (const path of ['/', '/auth/login', '/no/such/page']) {
            const res = route.loader(request(path))
            expect(res.status, path).toBe(302)
            expect(res.headers.get('Location'), path).toBe('/list/create')
        }
    })
    it('no site yet: the setup form\'s own address is not redirected to itself', () => {
        const res = catchAll(fallbackRoutes({ siteState: 'none' })).loader(request('/list/create'))
        expect(res.init?.status).toBe(404)
    })
    it('on the server, the admin\'s index redirects too; in the browser the admin page does that', () => {
        const server = fallbackRoutes({ siteState: 'none', adminPath: '/admin/', server: true })
        const index = server.find(r => r.path === '/admin')
        expect(index.loader().headers.get('Location')).toBe('/admin/create')
        expect(fallbackRoutes({ siteState: 'none', adminPath: '/admin' }).some(r => r.path === '/admin')).toBe(false)
        expect(fallbackRoutes({ siteState: 'exists', server: true }).some(r => r.path === '/list')).toBe(false)
    })
    it('reads the site state when the address is matched: routes built before the site existed stop redirecting', () => {
        let state = 'none'
        const route = catchAll(fallbackRoutes({ siteState: () => state }))
        expect(route.loader(request('/x')).status).toBe(302)
        state = 'exists'
        expect(route.loader(request('/x')).init?.status).toBe(404)
    })
})

describe('setResponseStatus: a component tells the server render its status', () => {
    afterEach(() => setRequestScopeProvider(() => null))
    it('sets the status on the request being rendered', () => {
        const scope = {}
        setRequestScopeProvider(() => scope)
        setResponseStatus(404)
        expect(scope.status).toBe(404)
    })
    it('does nothing where there is no request (the browser)', () => {
        setRequestScopeProvider(() => null)
        expect(() => setResponseStatus(404)).not.toThrow()
    })
})
