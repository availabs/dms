// The Menus tab's header, shared by its two editors (userMenuEditor.jsx,
// sideNavEditor.jsx): title, subtitle, scope pill, the editor's save actions,
// and the sub-tab strip (menusTab.jsx) when the pattern has more than one menu.
// `t` is the calling editor's theme (both carry these keys).
export default function MenusHeader({ t, Icon, subtitle, scopeLabel, scopeIcon = 'Pages', actions = null, tabs = null }) {
  return (
    <div className={t.header}>
      <div className={t.headerTitleWrap}>
        <div className={t.headerTitleRow}>
          <h1 className={t.headerTitle}>Menus</h1>
        </div>
        {subtitle && <p className={t.headerSubtitle}>{subtitle}</p>}
      </div>
      <div className={t.headerActions}>
        {scopeLabel && <span className={t.scopePill}><Icon icon={scopeIcon} className={t.scopePillIcon} />{scopeLabel}</span>}
        {actions}
      </div>
      {tabs}
    </div>
  );
}
