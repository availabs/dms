import { cloneDeep } from "lodash-es"

// The master site's dmsConfig with every app reference swapped to a tenant's app. Used by the tenant
// load in dmsSiteFactory, and by DmsSite's first render on a tenant host (which otherwise builds its
// routes for the MASTER app until that load lands).
//
// `siteType`: the tenant's own site type when the tenant row names one (`site_type`, e.g. `dev2` or
// `dev2:site`); without it the tenant's site has the master's instance, as every tenant a hub makes
// does. A hub serving production's sites unchanged needs it: MitigateNY's site is `prod:site`,
// TransportNY's `dev2:site`, and one master instance can't be both.
export function tenantScopedConfig(dmsConfig, tenantApp, siteType = null) {
    const tenantDmsConfig = cloneDeep(dmsConfig);
    tenantDmsConfig.app = tenantApp;
    tenantDmsConfig.format = { ...tenantDmsConfig.format, app: tenantApp };
    if (siteType) {
        const instance = `${siteType}`.split(':')[0];
        tenantDmsConfig.type = instance;
        tenantDmsConfig.format.type = `${instance}:site`;
    }
    if (Array.isArray(tenantDmsConfig.format.registerFormats)) {
        tenantDmsConfig.format.registerFormats.forEach(rf => { rf.app = tenantApp; });
    }
    if (Array.isArray(tenantDmsConfig.format.attributes)) {
        tenantDmsConfig.format.attributes.forEach(attr => {
            if (attr.format) attr.format = `${tenantApp}+${attr.format.split('+')[1]}`;
        });
    }
    return tenantDmsConfig;
}

// The site type a tenant row names (`site_type`), as a full `<instance>:site`, or null when it names none.
export function tenantSiteType(tenant) {
    const t = `${tenant?.site_type || ''}`.trim();
    if (!t) return null;
    return `${t.split(':')[0]}:site`;
}
