import React from 'react';
import { Link, useSearchParams } from 'react-router';
import { ThemeContext } from '../../../../ui/useTheme';
import { getPatternType } from '../../../registry';
import UserMenuEditor from './userMenuEditor';
import SideNavEditor from './sideNavEditor';
import { userMenuEditorTheme } from './userMenuEditor.theme';

// Pattern Editor → Menus (path `user_menu`, its old name, so links keep working).
// Two editors behind a sub-tab strip, picked by `?menu=`:
//   user menu — the avatar menu's links (userMenuEditor.jsx)
//   side nav  — primary (the pattern's pages) or a secondary list (sideNavEditor.jsx),
//               only for pattern types whose registry entry declares
//               admin.sideNavModes (page, datasets): the others never render it.
// Design: design_system_v6/pages/admin-pattern-side-nav.html.
export default function MenusTab(props) {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...userMenuEditorTheme, ...(theme?.admin?.userMenuEditor || {}) };
  const [searchParams] = useSearchParams();
  const modes = getPatternType(props.value?.pattern_type)?.admin?.sideNavModes;
  const hasSideNav = Array.isArray(modes) && modes.length > 0;
  const current = hasSideNav && searchParams.get('menu') === 'side_nav' ? 'side_nav' : 'user_menu';

  const tabs = hasSideNav ? (
    <nav className={t.subTabs}>
      <Link to="?menu=user_menu" replace className={current === 'user_menu' ? t.subTabOn : t.subTab}>user menu</Link>
      <Link to="?menu=side_nav" replace className={current === 'side_nav' ? t.subTabOn : t.subTab}>side nav</Link>
    </nav>
  ) : null;

  return current === 'side_nav'
    ? <SideNavEditor {...props} modes={modes} tabs={tabs} />
    : <UserMenuEditor {...props} tabs={tabs} />;
}
