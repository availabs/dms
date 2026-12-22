'use strict';
/**
 * What a caller gets in place of a row they may not read. One copy, for the Falcor reads (routes/dms/dms.route.js)
 * and sync (routes/sync/sync.js), so the two can't drift.
 */
const { getKind } = require('#db/type-utils.js');

/** A pattern row's stand-in: routing and branding. `data` is the row's parsed data. */
function noAccessPattern(data) {
  // Return minimal routing info so the client builds the route and
  // redirects to login instead of 404ing. `theme` must be included:
  // without it a transient auth failure renders the whole site with
  // the default theme (and the login redirect unbranded). `config`
  // stays out — schema info, not needed for routing/branding.
  //
  // `locations` and `retired_subdomains` are routing info too, and
  // omitting them broke the very thing this stub exists for:
  // getPatternMounts() / buildRetiredSubdomainMap()
  // (render/spa/utils/index.js) read them to resolve every non-primary
  // mount, so a pattern served at a `locations` mount registered NO
  // route for a logged-out visitor. `/tsmo` then fell through to
  // whatever catch-all sat at `/` and rendered THAT page instead of the
  // login screen — the auth gate lives inside
  // patterns/page/pages/view.jsx, so a route that never registers can
  // never redirect. Exposes nothing sensitive: mount points are the
  // same class of public routing data as `subdomain`/`base_url` above.
  return {
    id: 'no-access',
    base_url: data?.base_url,
    pattern_type: data?.pattern_type,
    subdomain: data?.subdomain,
    locations: data?.locations,
    retired_subdomains: data?.retired_subdomains,
    authPermissions: data?.authPermissions,
    name: data?.name,
    theme: data?.theme,
    // The env row a pattern's datasets live under: a pattern's sources are judged on that row's
    // grants, not the pattern's, so a user granted on the env but not on the pattern still
    // finds them. An id only; the env row is read under its own rule.
    dmsEnvId: data?.dmsEnvId,
    // A pattern's `public` settings: what its type chooses to show everyone, whether or not
    // they're granted on the row (e.g. where a nav widget files reports). Whatever the row
    // holds there is readable by anyone who can load the site, signed out included; the
    // type writes it from its own settings and keeps everything else out.
    public: data?.public,
  };
}

/** The `data` of the stand-in for a blocked row of `type`. The client reads `id: 'no-access'` as "you can't see this". */
const noAccessData = (type, data) => (getKind(type || '') === 'pattern' ? noAccessPattern(data) : { id: 'no-access' });

module.exports = { noAccessPattern, noAccessData };
