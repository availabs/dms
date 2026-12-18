// can(): the one client check (dms-manager/auth/can.js). The rule and grants here are the shapes the
// starter's Notes plugin and the page pattern declare; the answers are what dms-server's authorize gives.
import { describe, it, expect } from 'vitest'
import { can } from './can.js'

const mine = { perms: ['create-note'], creator: true }
const NOTE = {
  owner: ['ancestor:pattern', 'self'],
  escape: { owner: 'site', perms: ['*'] },
  ops: {
    read: { anyOf: [{ blank: true }, { perms: ['view-note'] }] },
    create: ['create-note'],
    edit: { default: { anyOf: [{ perms: ['edit-note'] }, mine] } },
    delete: { anyOf: [{ perms: ['edit-note'] }, mine] },
  },
  noChange: ['create-note'],
}
const anon = null
const ann = { id: 1, authed: true, groups: ['writers'] }
const bob = { id: 2, authed: true, groups: [] }
const boss = { id: 3, authed: true, groups: ['smoke Admin'] }
const owner = { id: 4, authed: true, groups: ['owners'] }
const SITE = { groups: { owners: ['*'] } }
const BLANK = { groups: { public: ['view-page'] } }               // what the route builder seeds: still blank
const GRANTED = { groups: { writers: ['create-note'], authenticated: ['view-note'] } }
const ask = (user, op, row, pattern = GRANTED) =>
  can({ user, app: 'smoke', rule: NOTE, owners: { 'ancestor:pattern': pattern, site: SITE }, op, row }).allow
const annsNote = { id: 10, created_by: 1 }
const bobsNote = { id: 11, created_by: 2 }

describe('can: structural ops on a row', () => {
  it('read: open while nothing is granted, then needs view-note', () => {
    expect(ask(anon, 'read', annsNote, BLANK)).toBe(true)
    expect(ask(anon, 'read', annsNote)).toBe(false)
    expect(ask(bob, 'read', annsNote)).toBe(true)                 // `authenticated` holds view-note
  })
  it('create: needs the permission; blank grants do not open a write', () => {
    expect(ask(ann, 'create')).toBe(true)
    expect(ask(bob, 'create')).toBe(false)
    expect(ask(anon, 'create')).toBe(false)
    expect(ask(bob, 'create', null, BLANK)).toBe(false)            // signed in + nothing granted: still no
  })
  it('edit and delete: your own rows with create-note, any row with edit-note', () => {
    expect(ask(ann, 'edit', annsNote)).toBe(true)
    expect(ask(ann, 'edit', bobsNote)).toBe(false)
    expect(ask(ann, 'delete', annsNote)).toBe(true)
    expect(ask(ann, 'delete', bobsNote)).toBe(false)
    const editors = { groups: { writers: ['edit-note'] } }
    expect(ask(ann, 'edit', bobsNote, editors)).toBe(true)
    expect(ask(bob, 'edit', bobsNote)).toBe(false)                 // made it, but holds no create-note
  })
  it('a refusal says why', () => {
    const d = can({ user: bob, app: 'smoke', rule: NOTE, owners: { 'ancestor:pattern': GRANTED, site: SITE }, op: 'create' })
    expect(d.allow).toBe(false)
    expect(d.reason).toMatch(/missing create-note/)
  })
})

describe('can: who is let through by position', () => {
  it('the site escape: `*` on the site row', () => {
    expect(ask(owner, 'delete', bobsNote)).toBe(true)
    expect(ask(owner, 'create', null, BLANK)).toBe(true)
  })
  it('`<app> Admin` passes, unless a row says reach.override: false', () => {
    expect(ask(boss, 'delete', bobsNote)).toBe(true)
    const closed = { ...GRANTED, reach: { override: false } }
    expect(ask(boss, 'delete', bobsNote, closed)).toBe(false)
  })
  it('the row\'s own grants spread over the pattern\'s; [] strips an inherited grant', () => {
    const shared = { ...bobsNote, authPermissions: { users: { 1: ['edit-note'] } } }
    expect(ask(ann, 'edit', shared)).toBe(true)
    const stripped = { ...annsNote, authPermissions: { groups: { writers: [] } } }
    expect(ask(ann, 'edit', stripped)).toBe(false)
  })
  it('reach.inherit: false on the row cuts off everything above it, the site escape included', () => {
    const sealed = { ...annsNote, authPermissions: { reach: { inherit: false }, users: { 2: ['edit-note'] } } }
    expect(ask(bob, 'edit', sealed)).toBe(true)
    expect(ask(ann, 'edit', sealed)).toBe(false)                   // her create-note came from the pattern
    expect(ask(owner, 'edit', sealed)).toBe(false)
  })
  it('an owner position that was not passed holds nothing: closed', () => {
    const d = can({ user: owner, app: 'smoke', rule: NOTE, owners: { 'ancestor:pattern': GRANTED }, op: 'delete', row: bobsNote })
    expect(d.allow).toBe(false)
  })
  it('grants stored per subdomain or as a JSON string are read the same way', () => {
    const bySub = JSON.stringify({ '*': GRANTED, songs: { groups: { writers: [] } } })
    const at = (subdomain) => can({ user: ann, app: 'smoke', rule: NOTE, owners: { 'ancestor:pattern': bySub, site: SITE }, op: 'create', subdomain }).allow
    expect(at('')).toBe(true)
    expect(at('songs')).toBe(false)
  })
})

describe('can: a permission name asked of the rule\'s owner', () => {
  const PAGE = { owner: ['ancestor:pattern', 'self'], escape: { owner: 'site', perms: ['*'] }, ops: { read: { anyOf: [{ blank: true }, { perms: ['view-page'] }] }, edit: { default: ['edit-page'] } } }
  const pattern = { groups: { writers: ['publish-page'] } }
  const named = (user, op, row) => can({ user, app: 'smoke', rule: PAGE, owners: { 'ancestor:pattern': pattern, site: SITE }, op, row }).allow
  it('holds it, or does not', () => {
    expect(named(ann, 'publish-page')).toBe(true)
    expect(named(bob, 'publish-page')).toBe(false)
    expect(named(owner, 'publish-page')).toBe(true)
  })
  it('granted on the row itself', () => {
    expect(named(bob, 'publish-page', { id: 5, authPermissions: { users: { 2: ['publish-page'] } } })).toBe(true)
  })
})

describe('can: a kind with no rule', () => {
  it('reads are open, writes need a sign-in (the server\'s default)', () => {
    expect(can({ user: anon, rule: undefined, op: 'read' }).allow).toBe(true)
    expect(can({ user: anon, rule: undefined, op: 'edit' }).allow).toBe(false)
    expect(can({ user: bob, rule: undefined, op: 'edit' }).allow).toBe(true)
  })
})

describe('can: `user: <field>`, the player named on the row', () => {
  const CHAR = {
    owner: ['ancestor:pattern', 'self'],
    ops: {
      create: ['create-character'],
      edit: { default: { anyOf: [{ perms: ['run-game'] }, { perms: ['create-character'], user: 'player_user_id' }] } },
      delete: { anyOf: [{ perms: ['run-game'] }, { perms: ['create-character'], user: 'player_user_id' }] },
    },
  }
  const players = { groups: { writers: ['create-character'], authenticated: ['create-character'] } }
  const askC = (user, op, row) => can({ user, app: 'smoke', rule: CHAR, owners: { 'ancestor:pattern': players, site: SITE }, op, row }).allow
  it('the named player edits; a handover moves the right', () => {
    expect(askC(ann, 'edit', { id: 20, created_by: 1, player_user_id: 1 })).toBe(true)
    expect(askC(bob, 'edit', { id: 20, created_by: 1, player_user_id: 1 })).toBe(false)
    expect(askC(ann, 'edit', { id: 20, created_by: 1, player_user_id: 2 })).toBe(false)   // handed to bob
    expect(askC(bob, 'delete', { id: 20, created_by: 1, player_user_id: '2' })).toBe(true)
  })
})

describe('can: a dataset (`:data`) row under a variant of the `data` rule', () => {
  const GM = ['update-source'], PLAY = ['edit-source-data']
  const VARIANT = {
    owner: ['ancestor:dmsenv', 'ancestor:source'],
    appliesWhen: 'split',
    noChange: PLAY,
    ops: {
      create: { anyOf: [{ perms: GM }, { perms: PLAY, user: 'player_user_id' }] },
      delete: GM,
      edit: { fieldsFrom: 'rule', byKey: { player_user_id: GM }, default: { anyOf: [{ perms: GM }, { perms: PLAY, user: 'player_user_id' }] } },
    },
  }
  const owners = { 'ancestor:source': { groups: { writers: PLAY, gms: [...GM, ...PLAY] } }, 'ancestor:dmsenv': {} }
  const gm = { id: 9, authed: true, groups: ['gms'] }
  const ask = (user, op, row, keys = []) => can({ user, app: 'smoke', rule: VARIANT, owners, op, row, keys, split: true }).allow
  it('judged as the server judges a split row', () => {
    expect(ask(ann, 'edit', { id: 1, player_user_id: 1 })).toBe(true)
    expect(ask(ann, 'edit', { id: 1, player_user_id: 2 })).toBe(false)
    expect(ask(ann, 'edit', { id: 1, player_user_id: 1 }, ['player_user_id'])).toBe(false)
    expect(ask(gm, 'edit', { id: 1, player_user_id: 1 }, ['player_user_id'])).toBe(true)
    expect(ask(ann, 'create', { player_user_id: 1 })).toBe(true)
    expect(ask(ann, 'create', { player_user_id: 2 })).toBe(false)
    expect(ask(ann, 'delete', { id: 1, player_user_id: 1 })).toBe(false)
  })
  it('without `split` the rule does not apply (any signed-in user), as before', () => {
    expect(can({ user: ann, app: 'smoke', rule: VARIANT, owners, op: 'edit', row: { id: 1, player_user_id: 2 } }).allow).toBe(true)
  })
})

describe('can: `when: [{ key, value }]`, one value of a field (gap 13)', () => {
  const GM = ['run-game'], PLAY = ['create-character']
  const SOFT = {
    owner: 'ancestor:pattern',
    ops: { edit: { fieldsFrom: 'rule', when: [{ key: 'deleted_at', value: null, perms: GM }], default: { anyOf: [{ perms: GM }, { perms: PLAY, user: 'player_user_id' }] } } },
  }
  const owners = { 'ancestor:pattern': { groups: { players: PLAY, gms: GM } } }
  const gm = { id: 9, authed: true, groups: ['gms'] }
  const player = { id: 1, authed: true, groups: ['players'] }
  const row = { id: 1, player_user_id: 1, deleted_at: '2026-12-16' }
  const ask = (user, keys, patch) => can({ user, app: 'smoke', rule: SOFT, owners, op: 'edit', row, keys, patch }).allow
  it('a player soft-deletes their own row but only the GM clears deleted_at', () => {
    expect(ask(player, ['deleted_at'], { deleted_at: '2026-12-17' })).toBe(true)
    expect(ask(player, ['deleted_at'], { deleted_at: null })).toBe(false)
    expect(ask(player, ['deleted_at'], {})).toBe(false)
    expect(ask(player, ['deleted_at'], { deleted_at: '' })).toBe(false)
    expect(ask(player, ['hp'], { hp: 3 })).toBe(true)
    expect(ask(gm, ['deleted_at'], { deleted_at: null })).toBe(true)
  })
})
