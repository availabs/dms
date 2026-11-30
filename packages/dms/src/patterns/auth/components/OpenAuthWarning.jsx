import React from 'react';
import { Link } from 'react-router';
import { AuthContext } from '../context';
import { ThemeContext } from '../../../ui/themeContext';
import { isUserAuthed } from '../../../utils/auth';
import { openAuthWarningTheme } from './OpenAuthWarning.theme';

// Shown on the Users and Groups pages to `${app} Admin` members and explicit `*` holders when the SITE
// ROW grants nothing: under the lenient rule (owner 2026-10-24) any signed-in user can then manage this
// project's users and groups, on the server as well (dms-server auth/utils/permissions.js). The auth
// verbs are site verbs (rule 3), so `authPermissions` here is the site row's.
// "Grants nothing" is judged the way the gate judges it: no group but `public`, no user.
export default function OpenAuthWarning({ app, authPermissions = {}, editUrl }) {
  const { user } = React.useContext(AuthContext) || {};
  const { theme } = React.useContext(ThemeContext) || {};
  const m = { ...openAuthWarningTheme, ...(theme?.auth?.authPages?.manage || {}) };

  const open = isUserAuthed({ user: { authed: true, groups: [] }, reqPermissions: ['auth-users'], authPermissions });
  const isAdmin = (user?.groups || []).includes(`${app} Admin`);
  const holdsAll = [
    ...((authPermissions.users || {})[user?.id] || []),
    ...(user?.groups || []).flatMap(g => (authPermissions.groups || {})[g] || []),
  ].includes('*');
  if (!open || !user?.authed || !(isAdmin || holdsAll)) return null;

  return (
    <div role="alert" className={m.openAuthWarning}>
      Anyone signed in can manage this site's users and groups.
      {' '}{editUrl ? <Link className={m.openAuthWarningLink} to={editUrl}>Choose who can</Link> : 'Choose who can in site admin'}.
    </div>
  );
}
