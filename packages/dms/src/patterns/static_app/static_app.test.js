import { describe, it, expect, vi } from 'vitest'
import { normalizeAppPath, mimeFor, parseManifest, isTextPath, OCTET_STREAM } from './appFiles'
import { acceptMessage, checkRequest, handleRequest, cleanData, toAppUser, errorReply, BridgeError, BRIDGE_TAG } from './bridgeHost'
import { getPatternType, stampPatternRow } from '../registry'
import { can } from '../../dms-manager/auth/can'
import '../index'

const ORIGIN = 'http://localhost:4891'

describe('file paths', () => {
  it('keeps relative paths', () => {
    expect(normalizeAppPath('index.html')).toBe('index.html')
    expect(normalizeAppPath('js/app.js')).toBe('js/app.js')
    expect(normalizeAppPath('docs/')).toBe('docs/index.html')
  })
  it.each([
    '../secret', 'a/../../b', './a', 'a/./b', '/etc/passwd', 'a//b', 'a\\b', '..', '.', '',
    'a%2e%2e/b', 'a\u0000b', 'a\nb', 'x'.repeat(600), null, 42,
  ])('refuses %j', (p) => expect(normalizeAppPath(p)).toBe(null))
})

describe('content types', () => {
  it('uses a well-formed stored type', () => expect(mimeFor('a.bin', 'image/png')).toBe('image/png'))
  it('ignores a malformed stored type', () => expect(mimeFor('a.js', 'text/html\r\nX-Evil: 1')).toMatch(/^text\/javascript/))
  it('derives from the extension', () => {
    expect(mimeFor('index.html')).toMatch(/^text\/html/)
    expect(mimeFor('app.css')).toMatch(/^text\/css/)
  })
  it('an unknown extension is application/octet-stream', () => {
    expect(mimeFor('run.exe')).toBe(OCTET_STREAM)
    expect(mimeFor('noext')).toBe(OCTET_STREAM)
  })
  it('text vs base64', () => { expect(isTextPath('a.js')).toBe(true); expect(isTextPath('a.png')).toBe(false) })
})

describe('manifest', () => {
  it('reads name, entry and kinds', () => {
    const { manifest } = parseManifest({ content: JSON.stringify({ name: 'Hi', kinds: ['note', { name: 'tally' }] }) })
    expect(manifest).toEqual({ name: 'Hi', entry: 'index.html', kinds: ['note', 'tally'] })
  })
  it('reads base64', () => {
    const content = Buffer.from(JSON.stringify({ entry: 'app.html', kinds: [] })).toString('base64')
    expect(parseManifest({ content, encoding: 'base64' }).manifest.entry).toBe('app.html')
  })
  it('refuses a bad entry or kind', () => {
    expect(parseManifest({ content: JSON.stringify({ entry: '../x.html' }) }).problem).toBeTruthy()
    expect(parseManifest({ content: JSON.stringify({ kinds: ['Bad Kind'] }) }).problem).toBeTruthy()
    expect(parseManifest({ content: '{nope' }).problem).toBeTruthy()
    expect(parseManifest(undefined).problem).toBeTruthy()
  })
})

describe('bridge: which messages are answered', () => {
  const frameWindow = {}
  const msg = (data, over = {}) => ({ origin: ORIGIN, source: frameWindow, data: { [BRIDGE_TAG]: 1, ...data }, ...over })
  const ctx = { contentOrigin: ORIGIN, frameWindow }
  it('takes a request from the app frame on the content origin', () => {
    expect(acceptMessage(msg({ type: 'request', id: 'r1', op: 'list', kind: 'note' }), ctx)).toMatchObject({ op: 'list', kind: 'note' })
    expect(acceptMessage(msg({ type: 'hello' }), ctx)).toEqual({ type: 'hello' })
  })
  it('drops a message from any other origin', () => {
    expect(acceptMessage(msg({ type: 'request', id: 'r1', op: 'list', kind: 'note' }, { origin: 'http://localhost:4890' }), ctx)).toBe(null)
    expect(acceptMessage(msg({ type: 'request', id: 'r1', op: 'list', kind: 'note' }, { origin: 'https://evil.example' }), ctx)).toBe(null)
    expect(acceptMessage(msg({ type: 'hello' }, { origin: 'null' }), ctx)).toBe(null)
  })
  it('drops a message from another window on the right origin', () => {
    expect(acceptMessage(msg({ type: 'request', id: 'r1', op: 'list', kind: 'note' }, { source: {} }), ctx)).toBe(null)
  })
  it('drops what is not a bridge message', () => {
    expect(acceptMessage({ origin: ORIGIN, source: frameWindow, data: 'hi' }, ctx)).toBe(null)
    expect(acceptMessage(msg({ type: 'request', op: 'list' }), ctx)).toBe(null)   // no id
    expect(acceptMessage(msg({ type: 'request', id: 'r', op: 'list' }), { contentOrigin: null, frameWindow })).toBe(null)
  })
})

describe('bridge: which requests are allowed', () => {
  const kinds = ['note']
  it('refuses an undeclared kind', () => {
    expect(() => checkRequest({ op: 'list', kind: 'secret', args: [] }, { kinds })).toThrow(/doesn't list/)
    expect(() => checkRequest({ op: 'create', kind: undefined, args: [{}] }, { kinds })).toThrow(BridgeError)
  })
  it('refuses an unknown op', () => expect(() => checkRequest({ op: 'raw', kind: 'note', args: [] }, { kinds })).toThrow(/Unknown/))
  it('checks arguments', () => {
    expect(() => checkRequest({ op: 'get', kind: 'note', args: ['1 or 1=1'] }, { kinds })).toThrow(/id/)
    expect(() => checkRequest({ op: 'update', kind: 'note', args: [5, 'x'] }, { kinds })).toThrow(/object/)
    expect(() => checkRequest({ op: 'create', kind: 'note', args: [[]] }, { kinds })).toThrow(/object/)
    expect(() => checkRequest({ op: 'create', kind: 'note', args: [{ x: 'y'.repeat(1100000) }] }, { kinds })).toThrow(/1 MB/)
  })
  it('user needs no kind', () => expect(() => checkRequest({ op: 'user', args: [] }, { kinds })).not.toThrow())
  it('strips keys an app may not set', () => {
    expect(cleanData({ id: 1, type: 'x|page', kind: 'other', authPermissions: { users: { 1: ['*'] } }, parent_id: 3, created_by: 9, title: 'ok' }))
      .toEqual({ title: 'ok' })
  })
  it('never hands the app the token', () => {
    expect(toAppUser({ id: 7, email: 'a@b', groups: ['public'], token: 'SECRET', authed: true })).toEqual({ id: '7', email: 'a@b', groups: ['public'] })
    expect(toAppUser(null)).toBe(null)
    expect(toAppUser({ authed: false })).toBe(null)
  })
})

describe('bridge: answering', () => {
  const recordType = 'hello|record'
  const rows = [
    { id: '1', type: recordType, kind: 'note', text: 'a', app: 'x', created_by: '7' },
    { id: '2', type: recordType, kind: 'other', text: 'b' },
    { id: '3', type: 'hello|file', kind: 'note', path: 'index.html' },
    { id: 'no-access', type: recordType, kind: 'note' },
  ]
  const api = () => ({
    list: vi.fn(async () => rows),
    get: vi.fn(async (id) => rows.find(r => r.id === id) || null),
    create: vi.fn(async () => ({ id: '1' })),
    update: vi.fn(async () => ({})),
    remove: vi.fn(async () => ({})),
  })
  const ctx = (a) => ({ user: { id: 7, token: 'SECRET', authed: true }, recordType, kinds: ['note'], api: a })
  it('lists only this pattern\'s records of the kind', async () => {
    const out = await handleRequest({ op: 'list', kind: 'note', args: [] }, ctx(api()))
    expect(out.map(r => r.id)).toEqual(['1'])
    expect(out[0].type).toBeUndefined()
  })
  it('creates with the kind from the call, not the data', async () => {
    const a = api()
    await handleRequest({ op: 'create', kind: 'note', args: [{ text: 'hi', kind: 'other', type: 'site|x:pattern' }] }, ctx(a))
    expect(a.create).toHaveBeenCalledWith({ text: 'hi', kind: 'note' })
  })
  it('will not update a row of another kind or another row type', async () => {
    for (const id of ['2', '3', '99']) {
      const a = api()
      await expect(handleRequest({ op: 'update', kind: 'note', args: [id, { text: 'x' }] }, ctx(a))).rejects.toMatchObject({ code: 'not_found' })
      expect(a.update).not.toHaveBeenCalled()
    }
  })
  it('will not delete a row of another kind', async () => {
    const a = api()
    await expect(handleRequest({ op: 'delete', kind: 'note', args: ['3'] }, ctx(a))).rejects.toMatchObject({ code: 'not_found' })
    expect(a.remove).not.toHaveBeenCalled()
  })
  it('updates a record of the kind, with reserved keys stripped', async () => {
    const a = api()
    await handleRequest({ op: 'update', kind: 'note', args: ['1', { text: 'x', kind: 'other', authPermissions: {} }] }, ctx(a))
    expect(a.update).toHaveBeenCalledWith('1', { text: 'x' })
  })
  it('refuses an undeclared kind before calling the api', async () => {
    const a = api()
    await expect(handleRequest({ op: 'list', kind: 'other', args: [] }, ctx(a))).rejects.toMatchObject({ code: 'kind_not_declared' })
    expect(a.list).not.toHaveBeenCalled()
  })
  it('passes the server\'s refusal on with a code', () => {
    expect(errorReply(new Error('Sign in to do this')).code).toBe('sign_in_required')
    expect(errorReply(new Error('Not authorized: missing use-app')).code).toBe('forbidden')
  })
})

describe('the pattern type', () => {
  const def = getPatternType('static_app')
  it('is registered with its row kinds\' rules', () => {
    expect(Object.keys(def.authRules).sort()).toEqual(['blob', 'file', 'record', 'release'])
    expect(def.admin.addable).toBe(true)
  })
  it('blobs: immutable through the row API; releases: written by the server only', () => {
    expect(def.authRules.blob.serverOnly).toEqual(['edit', 'delete'])
    expect(def.authRules.release.serverOnly).toBe(true)
  })
  it('the pattern row\'s live_release is claimed for edit-app, beside edit-pattern\'s *', () => {
    const self = def.authVocabulary.self
    expect(self.find(v => v.value === 'edit-app')).toMatchObject({ fields: ['live_release'] })
    expect(self.find(v => v.value === 'edit-pattern').fields).toEqual(['*'])
  })
  it('a new pattern starts with public view-app and authenticated use-app', () => {
    const row = stampPatternRow({ pattern_type: 'static_app', name: 'App' })
    expect(row.authPermissions.groups).toEqual({ public: ['view-app'], authenticated: ['use-app'] })
    expect(row.authRules.record).toBeTruthy()
  })
  const grants = { groups: { public: ['view-app'], authenticated: ['use-app'] }, users: { 9: ['manage-records'] } }
  const ask = (user, op, row) => can({ user, app: 'a', rule: def.authRules.record, owners: { 'ancestor:pattern': grants }, op, row }).allow
  const ana = { id: 5, authed: true, groups: [] }, ben = { id: 6, authed: true, groups: [] }, mod = { id: 9, authed: true, groups: [] }
  it('records: signed out may not read or create', () => {
    expect(ask(null, 'read', { kind: 'n' })).toBe(false)
    expect(ask(null, 'create', { kind: 'n' })).toBe(false)
  })
  it('records: signed in may create; only the creator, the named owner or a manager may change', () => {
    expect(ask(ana, 'create', { kind: 'n' })).toBe(true)
    expect(ask(ana, 'edit', { kind: 'n', created_by: '5' })).toBe(true)
    expect(ask(ben, 'edit', { kind: 'n', created_by: '5' })).toBe(false)
    expect(ask(ben, 'delete', { kind: 'n', created_by: '5' })).toBe(false)
    expect(ask(ben, 'edit', { kind: 'n', created_by: '5', owner_user_id: '6' })).toBe(true)
    expect(ask(mod, 'delete', { kind: 'n', created_by: '5' })).toBe(true)
  })
  it('files: public may read, only edit-app may write', () => {
    const askFile = (user, op) => can({ user, app: 'a', rule: def.authRules.file, owners: { 'ancestor:pattern': grants }, op, row: { path: 'x' } }).allow
    expect(askFile(null, 'read')).toBe(true)
    expect(askFile(ana, 'create')).toBe(false)
    expect(askFile(ana, 'edit')).toBe(false)
  })
})

describe('bridge: refusals as the data layer hands them over', () => {
  it('reads a Falcor error value', () => {
    expect(errorReply({ value: { message: 'Not authorized: missing use-app' } })).toEqual({ code: 'forbidden', message: 'Not authorized: missing use-app' })
    expect(errorReply([{ path: ['dms'], value: { message: 'Sign in to do this' } }]).code).toBe('sign_in_required')
    expect(errorReply(new Error('[object Object]'))).toMatchObject({ code: 'refused' })
    expect(errorReply(new Error('[object Object]'), { signedIn: false })).toMatchObject({ code: 'sign_in_required' })
  })
})
