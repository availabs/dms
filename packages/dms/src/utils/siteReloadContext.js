import { createContext } from 'react';

// reloadSite(): load the site again and rebuild the routes from it. Routes are built once per page load
// (DmsSite, render/spa/dmsSiteFactory.jsx), so a change that adds or removes routes shows only after a
// reload unless whoever made it calls this. Used by the setup form once the site exists. A no-op outside
// DmsSite.
export const SiteReloadContext = createContext(() => {});
