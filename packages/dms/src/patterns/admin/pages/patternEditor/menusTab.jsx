import React from 'react';
import { Link, useSearchParams } from 'react-router';
import { ThemeContext } from '../../../../ui/useTheme';
import { getPatternType } from '../../../registry';
import UserMenuEditor from './userMenuEditor';
import SideNavEditor from './sideNavEditor';
import { userMenuEditorTheme } from './userMenuEditor.theme';

// Pattern Editor → Menus (path `user_menu`, its old name, so links keep working).
// Three editors behind a sub-tab strip, picked by `?menu=`:
//   user menu — the avatar menu's links (userMenuEditor.jsx)
//   side nav  — pages or the custom list (sideNavEditor.jsx, target sideNav)
//   top nav   — none, pages or the same custom list (sideNavEditor.jsx, target topNav)
// The two navs share ONE custom list, as Layout always has. The nav sub-tabs show only
// for pattern types whose registry entry declares admin.navModes (page, datasets):
// the others never render these navs.
// Design: design_system_v6/pages/admin-pattern-side-nav.html.
const NAV_TABS = [
  { key: 'side_nav', label: 'side nav', target: 'sideNav' },
  { key: 'top_nav', label: 'top nav', target: 'topNav' },
];

export default function MenusTab(props) {
  const { theme } = React.useContext(ThemeContext) || {};
  const t = { ...userMenuEditorTheme, ...(theme?.admin?.userMenuEditor || {}) };
  const [searchParams] = useSearchParams();
  const modes = getPatternType(props.value?.pattern_type)?.admin?.navModes;
  const hasNavs = Array.isArray(modes) && modes.length > 0;
  const navTab = hasNavs ? NAV_TABS.find(n => n.key === searchParams.get('menu')) : null;
  const current = navTab?.key || 'user_menu';

  const tabs = hasNavs ? (
    <nav className={t.subTabs}>
      <Link to="?menu=user_menu" replace className={current === 'user_menu' ? t.subTabOn : t.subTab}>user menu</Link>
      {NAV_TABS.map(n => (
        <Link key={n.key} to={`?menu=${n.key}`} replace className={current === n.key ? t.subTabOn : t.subTab}>{n.label}</Link>
      ))}
    </nav>
  ) : null;

  // keyed by target: each nav seeds its own draft
  return navTab
    ? <SideNavEditor key={navTab.target} {...props} target={navTab.target} modes={modes} tabs={tabs} />
    : <UserMenuEditor {...props} tabs={tabs} />;
}
