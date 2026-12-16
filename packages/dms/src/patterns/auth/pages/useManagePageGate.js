import React from "react";
import { useLocation, useNavigate } from "react-router";
import { AuthContext } from "../context";
import { canOpenManagePage } from "../../../dms-manager/auth/permissions";
import { PatternAuthContext } from "../../../utils/patternAuthContext";

// In-page gate for the auth manage pages (Users, Groups). Their routes declare
// `reqPermissions`, but the route-level check never blocks (defect A in
// src/dms/planning/tasks/current/auth-permission-chain-and-unguarded-writes.md),
// so without this the pages open for anyone who types the URL.
//
// Same rule as the server's permission path (dms-server auth/utils/permissions.js
// authority): the user belongs to this project (a group of it besides `public`),
// and is `${app} Admin` or holds the permission on the site's grants
// (dms-manager/auth/permissions.js canOpenManagePage).
// Reads the LIVE user from AuthContext: on refresh the user is seeded with a
// placeholder `groups: ['public']` and `isAuthenticating`, and nothing is
// judged until the real groups arrive.
//
// `reqPermission` null: `${app} Admin` only, as the
// Access log page's server route (dms-server access-log GET /dms-admin/:app/access-log).
//
// Logged out → login; no permission → home. Returns whether the page may render
// (and load its data).
export function useManagePageGate(reqPermission, authPermissions = {}) {
  const { user, baseUrl } = React.useContext(AuthContext) || {};
  const { app } = React.useContext(PatternAuthContext);
  const navigate = useNavigate();
  const location = useLocation();
  const allowed = canOpenManagePage(user, app, reqPermission, authPermissions);

  React.useEffect(() => {
    if (!user?.authed) {
      navigate(`${baseUrl || ''}/login`, { state: { from: location.pathname } });
      return;
    }
    if (user?.isAuthenticating) return;
    if (!allowed) navigate('/');
  }, [user?.authed, user?.isAuthenticating, allowed]);

  return allowed && !user?.isAuthenticating;
}
