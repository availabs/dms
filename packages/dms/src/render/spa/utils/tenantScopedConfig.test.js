// A hub loads each tenant with the master's config, app swapped, and the tenant's own site type when its
// row names one: a hub serving production's sites unchanged has tenants on different instances
// (MitigateNY `prod:site`, TransportNY `dev2:site`).
import { describe, expect, test } from 'vitest';
import { tenantScopedConfig, tenantSiteType } from './tenantScopedConfig';

const master = () => ({
  app: 'dev',
  type: 'prod',
  format: {
    app: 'dev',
    type: 'prod:site',
    registerFormats: [{ app: 'dev', type: 'pattern' }],
    attributes: [{ key: 'patterns', format: 'dev+pattern' }, { key: 'site_name' }],
  },
});

describe('tenantScopedConfig', () => {
  test("swaps every app reference to the tenant's", () => {
    const c = tenantScopedConfig(master(), 'npmrdsv5');
    expect(c.app).toBe('npmrdsv5');
    expect(c.format.app).toBe('npmrdsv5');
    expect(c.format.registerFormats[0].app).toBe('npmrdsv5');
    expect(c.format.attributes[0].format).toBe('npmrdsv5+pattern');
    expect(c.format.attributes[1].format).toBeUndefined();
  });

  test("without a site type the tenant keeps the master's instance (every tenant a hub makes)", () => {
    const c = tenantScopedConfig(master(), 'landbank');
    expect(c.type).toBe('prod');
    expect(c.format.type).toBe('prod:site');
  });

  test("with a site type the tenant's own instance, given bare or with :site", () => {
    for (const t of ['dev2', 'dev2:site']) {
      const c = tenantScopedConfig(master(), 'npmrdsv5', t);
      expect(c.type).toBe('dev2');
      expect(c.format.type).toBe('dev2:site');
    }
  });

  test('leaves the master config untouched', () => {
    const m = master();
    tenantScopedConfig(m, 'npmrdsv5', 'dev2');
    expect(m).toEqual(master());
  });
});

describe('tenantSiteType', () => {
  test("a tenant row's site_type as a full site type, or null", () => {
    expect(tenantSiteType({ app: 'npmrdsv5', site_type: 'dev2' })).toBe('dev2:site');
    expect(tenantSiteType({ app: 'npmrdsv5', site_type: 'dev2:site' })).toBe('dev2:site');
    expect(tenantSiteType({ app: 'landbank', subdomain: 'landbank' })).toBeNull();
    expect(tenantSiteType({ site_type: '  ' })).toBeNull();
    expect(tenantSiteType(undefined)).toBeNull();
  });
});
