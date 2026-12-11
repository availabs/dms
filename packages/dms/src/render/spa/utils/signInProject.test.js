// Which auth project a site signs in to (dmsSiteFactory). A hub tenant's app may be named apart from its
// subdomain (tenant `mny` → app `mitigat-ny-prod` on a hub that serves production's names unchanged); the
// login database only knows the app.
import { describe, expect, test } from 'vitest';
import { signInProject } from './signInProject';

const hub = { isMultiTenant: true, onAliasHost: false, tenantSubdomain: false, PROJECT_NAME: undefined, app: 'dev' };

describe('signInProject', () => {
  test("a tenant subdomain whose app is named apart: the tenant's app", () => {
    expect(signInProject({ ...hub, tenantSubdomain: 'mny', tenantApp: 'mitigat-ny-prod' })).toBe('mitigat-ny-prod');
  });

  test('a tenant subdomain named like its app: unchanged (availabs.com)', () => {
    expect(signInProject({ ...hub, app: 'hub', tenantSubdomain: 'landbank', tenantApp: 'landbank' })).toBe('landbank');
  });

  test('a tenant subdomain before the tenant is known: the subdomain, as before', () => {
    expect(signInProject({ ...hub, tenantSubdomain: 'mny', tenantApp: null })).toBe('mny');
  });

  test("an alias domain: the tenant's app, else the root's app until it resolves", () => {
    expect(signInProject({ ...hub, onAliasHost: true, tenantApp: 'mitigat-ny-prod' })).toBe('mitigat-ny-prod');
    expect(signInProject({ ...hub, onAliasHost: true, tenantApp: null })).toBe('dev');
  });

  test("the hub's root host: the configured project, else the root's app", () => {
    expect(signInProject({ ...hub, tenantApp: 'stale' })).toBe('dev');
    expect(signInProject({ ...hub, PROJECT_NAME: 'avail' })).toBe('avail');
  });

  test('a single-site build ignores tenants', () => {
    const single = { isMultiTenant: false, onAliasHost: false, tenantSubdomain: 'tsmo', tenantApp: 'x', app: 'npmrdsv5' };
    expect(signInProject(single)).toBe('npmrdsv5');
    expect(signInProject({ ...single, PROJECT_NAME: 'npmrdsv5_project' })).toBe('npmrdsv5_project');
  });
});
