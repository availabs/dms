import React, {useContext} from "react"
import {Link, useLocation} from 'react-router'
import { CMSContext } from '../context'
import { AuthContext } from "../../auth/context";
import { ThemeContext, getComponentTheme } from "../../../ui/useTheme";
import {userMenuTheme} from './userMenu.theme'
import { isUserAuthed, rankUserGroups } from "../../../utils/auth";
import { PatternAuthContext } from "../../../utils/patternAuthContext";
import { loadItemFresh } from "../../../api";
import { SiteUserMenuContext } from "../../../utils/userMenuContext";
import { resolveUserMenuItems } from "../../../utils/userMenus";

// import {NavItem, NavMenu, NavMenuItem, NavMenuSeparator, withAuth} from 'components/avl-components/src'
// import user from "@availabs/ams/dist/reducers/user";

const DMS_SYNC_ENABLED = typeof import.meta !== 'undefined'
  && import.meta.env?.VITE_DMS_SYNC === '1';

const syncStatusKey = (status) => status ? `${status.charAt(0).toUpperCase()}${status.slice(1)}` : null

// How often a tab becoming visible again may re-check the page room.
const ROOM_RECHECK_MS = 30000;

// Defaults for ONLY the room-health and discard-local-data keys, spread under the
// site theme so a site theme that predates them still renders the red ring / rows. Deliberately not
// the whole default style: site themes that override pages.userMenu (mny admin,
// tessera v6, landbank, wcdb, transportny) must keep rendering exactly as before.
const roomHealthThemeDefaults = Object.fromEntries(
  Object.entries(userMenuTheme.styles[0]).filter(([k]) => k === 'syncRingStale' || k.startsWith('syncRoom') || k.startsWith('syncDiscard') || k.startsWith('syncConflict'))
);

const UserMenu = ({activeStyle, syncStatus, roomStale}) => {
    const { theme, UI } = useContext(ThemeContext)
    const { user } = useContext(AuthContext)
    const patternAuth = useContext(PatternAuthContext)
    const groups = rankUserGroups({ user, ...patternAuth })
    const { Icon } = UI;
    const menuTheme = { ...roomHealthThemeDefaults, ...(getComponentTheme(theme, 'pages.userMenu', activeStyle) || userMenuTheme.styles[0]) }
    // A stale page room outranks connection status: saving here would revert the page.
    const ringKey = roomStale ? 'syncRingStale' : syncStatus ? `syncRing${syncStatusKey(syncStatus)}` : null

    return (
      <div className={menuTheme.userMenuContainer}>
        <div className={menuTheme.avatarWrapper}>
          <div className={`${menuTheme.avatar} ${ringKey ? `${menuTheme.syncRing} ${menuTheme[ringKey] || ''}` : ''}`}>
              <Icon icon={'User'} className={menuTheme.avatarIcon} />
          </div>
        </div>
        <div className={menuTheme.infoWrapper}>
          <div className={menuTheme.emailText}>{user.email ? user.email : ''}</div>
          <div className={menuTheme.groupText} title={groups.length > 1 ? groups.join(', ') : undefined}>{groups[0] || ''}</div>
        </div>
      </div>
    )
}

const EditControl = ({activeStyle}) => {
  const { theme, UI } = useContext(ThemeContext)
  const { user } = useContext(AuthContext) || {}
  const { isUserAuthed = () => false,  baseUrl='/', hasEditor = true } = useContext(CMSContext) || {}
  const location = useLocation()
  const { Icon } = UI
  const menuTheme = getComponentTheme(theme, 'pages.userMenu', activeStyle) || userMenuTheme.styles[0]
  const edit = React.useMemo(() => {
    return location.pathname.replace(`${baseUrl}`,'').split('/')?.[1] === 'edit'
  },[location])

  const urlpath = edit ? location?.pathname.replace(`${baseUrl}/edit`,'') : location?.pathname.replace(`${baseUrl}`,'')
  //console.log('test', edit,urlpath,location?.pathname, baseUrl)
    return <>
      {(
        hasEditor &&
        user?.authed &&
        isUserAuthed([
            'create-page',
            'edit-page',
            'edit-page-permissions',
            'publish-page'
        ])
      ) && (
        <div className={menuTheme.editControlWrapper}>
          <Link className={menuTheme.iconWrapper} to={`${baseUrl}${edit ? '' : '/edit'}${urlpath}${location.search}`}>
            {/*have to use rr to get query paramswindow.location.search*/}
            <Icon icon={edit ? menuTheme.viewIcon : menuTheme.editIcon} className={menuTheme.icon} />
          </Link>
        </div>
      )}
    </>
}

export default function UserMenuContainer ({title, children, activeStyle, navigableMenuActiveStyle}) {
  // Menus saved since this page loaded (utils/userMenuContext.js): the site's
  // Default menu and patterns' own menus. Empty until then.
  const liveMenus = useContext(SiteUserMenuContext);
  const { user, viewAsUser, setViewAsUser } = React.useContext(AuthContext) || {}
  const { baseUrl = '', app, authPermissions, falcor } = React.useContext(CMSContext) || {}
  const { theme, UI } = React.useContext(ThemeContext) || {}
  const { NavigableMenu, Icon, DeleteModal } = UI;
  const location = useLocation();
  const menuTheme = { ...roomHealthThemeDefaults, ...(getComponentTheme(theme, 'pages.userMenu', activeStyle) || userMenuTheme.styles[0]) }

  const isAdmin = React.useMemo(
    () => (user?.groups || []).some(g => g === `${app} Admin`)
      || isUserAuthed({ user, authPermissions, reqPermissions: ['view-as'] }),
    [user?.groups, app, authPermissions]
  );

  const [syncStatus, setSyncStatus] = React.useState(null);
  const [syncPending, setSyncPending] = React.useState(0);
  const [syncCollab, setSyncCollab] = React.useState({ rooms: 0, peers: 0 });
  // edits the server refused as made on an out-of-date copy (sync-manager.js healStale)
  const [syncConflicts, setSyncConflicts] = React.useState([]);

  React.useEffect(() => {
    if (!DMS_SYNC_ENABLED) return;
    let cancelled = false;
    let unsubStatus = () => {};
    let unsubCollab = () => {};
    let unsubConflict = () => {};
    import('../../../sync/sync-manager.js').then(({ onStatusChange, getPendingCount, onCollabChange, getCollabInfo, onConflict, getConflicts }) => {
      if (cancelled) return;
      setSyncCollab(getCollabInfo());
      unsubStatus = onStatusChange(async (s) => {
        setSyncStatus(s);
        setSyncPending(await getPendingCount());
      });
      unsubCollab = onCollabChange(setSyncCollab);
      setSyncConflicts(getConflicts());
      unsubConflict = onConflict((list) => setSyncConflicts([...list]));
    });
    return () => { cancelled = true; unsubStatus(); unsubCollab(); unsubConflict(); };
  }, []);

  const handleDismissConflicts = async () => {
    const { dismissConflicts } = await import('../../../sync/sync-manager.js');
    dismissConflicts();
  };

  // Page-room health (sync/room-health.js): is the page room this tab has open
  // (edit mode only) the same as the page's saved sections? Checked once when
  // the room becomes ready, and again when the tab becomes visible (throttled).
  // The saved row is read fresh from the server — never the local mirror.
  const [roomHealth, setRoomHealth] = React.useState({ status: 'idle' });
  const roomHealthApi = React.useRef(null);
  const fetchSaved = React.useCallback((pageId) => loadItemFresh(falcor, app, pageId), [falcor, app]);

  React.useEffect(() => {
    if (!DMS_SYNC_ENABLED || !falcor || !app) return;
    let cancelled = false;
    let unsubs = [];
    import('../../../sync/room-health.js').then((mod) => {
      if (cancelled) return;
      roomHealthApi.current = mod;
      let checkedPage = null;
      const check = () => mod.checkRoomHealth(fetchSaved);
      unsubs.push(mod.onRoomHealthChange(setRoomHealth));
      unsubs.push(mod.onPageRoomChange(() => {
        const room = mod.currentPageRoom();
        if (!room) { checkedPage = null; return; }
        if (room.pageId !== checkedPage) { checkedPage = room.pageId; check(); }
      }));
      const onVisible = () => {
        if (document.visibilityState !== 'visible' || !mod.currentPageRoom()) return;
        if (Date.now() - (mod.getRoomHealth().checkedAt || 0) > ROOM_RECHECK_MS) check();
      };
      document.addEventListener('visibilitychange', onVisible);
      unsubs.push(() => document.removeEventListener('visibilitychange', onVisible));
      // A room may already be open (menu mounted after the editor).
      const room = mod.currentPageRoom();
      if (room) { checkedPage = room.pageId; check(); }
    });
    return () => { cancelled = true; unsubs.forEach((u) => u()); };
  }, [falcor, app, fetchSaved]);

  const roomBusy = ['checking', 'repairing'].includes(roomHealth.status);
  const handleRoomCheck = React.useCallback(() => {
    if (!roomBusy) roomHealthApi.current?.checkRoomHealth(fetchSaved);
  }, [roomBusy, fetchSaved]);
  const handleRoomRepair = React.useCallback(() => {
    if (!roomBusy) roomHealthApi.current?.repairRoom(fetchSaved);
  }, [roomBusy, fetchSaved]);

  const roomHealthLabel = {
    checking: 'Checking page room…',
    repairing: 'Updating page room…',
    ok: 'Page room matches saved sections',
    busy: 'Page is being edited — check again in a moment',
    stale: `Page room differs from saved sections (saved ${roomHealth.savedCount} · room ${roomHealth.roomCount} · ${roomHealth.common} in common). Saving a section here would revert the saved version.`,
    error: `Page room check failed: ${roomHealth.error}`,
  }[roomHealth.status];

  const roomHealthItems = roomHealth.status !== 'idle' && roomHealthLabel
    ? [
        {
          type: () => (
            <div className={roomHealth.status === 'stale' ? menuTheme.syncRoomStaleWrapper : menuTheme.syncRoomWrapper}>
              <Icon
                icon={roomHealth.status === 'ok' ? 'CircleCheck' : roomHealth.status === 'stale' || roomHealth.status === 'error' ? 'Alert' : 'Refresh'}
                className={menuTheme.syncRoomIcon}
              />
              <span className={menuTheme.syncRoomLabel}>{roomHealthLabel}</span>
            </div>
          ),
        },
        ...(roomHealth.status === 'stale' ? [{
          type: () => (
            <div className={`${menuTheme.syncRoomRepair} ${roomBusy ? menuTheme.syncRoomActionDisabled : ''}`} onClick={handleRoomRepair}>
              <Icon icon={'Refresh'} className={menuTheme.syncRoomIcon} />
              <span className={menuTheme.syncRoomLabel}>
                {roomHealth.peerActive
                  ? 'Someone else is editing this page — update room from database anyway'
                  : 'Update room from database'}
              </span>
            </div>
          ),
        }] : []),
        {
          type: () => (
            <div className={`${menuTheme.syncRoomAction} ${roomBusy ? menuTheme.syncRoomActionDisabled : ''}`} onClick={handleRoomCheck}>
              <Icon icon={'Refresh'} className={menuTheme.syncRoomIcon} />
              <span className={menuTheme.syncRoomLabel}>Check page room again</span>
            </div>
          ),
        },
      ]
    : [];

  const syncLabel = syncStatus === 'syncing' && syncPending > 0
    ? `Syncing (${syncPending})`
    : syncStatusKey(syncStatus);

  const handleClearPendingMutations = React.useCallback(async () => {
    if (syncPending === 0) return;
    const { clearPendingMutations, getPendingCount } = await import('../../../sync/sync-manager.js');
    await clearPendingMutations();
    setSyncPending(await getPendingCount());
  }, [syncPending]);

  // "Discard local data": throw away this browser's mirror of this app and
  // reload from the server — for when the mirror has drifted in a way sync
  // doesn't heal (e.g. a page the server deleted still rendering here).
  // This browser only: it can't fix a stale page room (that lives on the
  // server — use "Update room from database"). Offline it would leave nothing
  // to read, so it's disabled then. The full reload is deliberate, not
  // navigation: it's what drops the in-memory sync state (Yjs docs, scope,
  // in-flight bootstraps) that would otherwise write the old view back.
  const [discarding, setDiscarding] = React.useState(false);
  // null = modal closed; otherwise this app's unsent-edit summary for the prompt.
  const [discardPrompt, setDiscardPrompt] = React.useState(null);
  const discardDisabled = discarding || ['disconnected', 'recovering'].includes(syncStatus);
  const handleDiscardClick = React.useCallback(async () => {
    if (discardDisabled) return;
    const { getPendingSummary } = await import('../../../sync/sync-manager.js');
    setDiscardPrompt(await getPendingSummary());
  }, [discardDisabled]);
  const handleDiscardConfirm = React.useCallback(async () => {
    setDiscarding(true);
    try {
      const { discardLocalData } = await import('../../../sync/sync-manager.js');
      await discardLocalData();
    } catch (err) {
      console.error('[sync] discard local data failed:', err);
      setDiscarding(false);
      setDiscardPrompt(prev => prev && { ...prev, error: err.message });
      return;
    }
    window.location.reload();
  }, []);
  const discardPromptText = discardPrompt && [
    "This browser's copy of the site will be deleted and reloaded from the server.",
    discardPrompt.total > 0 && `${discardPrompt.total} unsent edit${discardPrompt.total === 1 ? '' : 's'} will be discarded.`,
    discardPrompt.creates > 0 && `${discardPrompt.creates} of them create${discardPrompt.creates === 1 ? 's an item that exists' : ' items that exist'} only in this browser and will be lost.`,
    'Other open tabs of this site will reload too.',
    discardPrompt.error && `Discard failed: ${discardPrompt.error}`,
  ].filter(Boolean).join(' ');

  const syncMenuItems = syncStatus
    ? [
        { type: 'separator' },
        {
          type: () => (
            <div className={menuTheme.syncStatusWrapper}>
              <div className={`${menuTheme.syncStatusDot} ${menuTheme[`syncDot${syncStatusKey(syncStatus)}`] || ''}`} />
              <span className={menuTheme.syncStatusLabel}>{syncLabel}</span>
              {syncCollab.rooms > 0 && (
                <div className={menuTheme.syncCollabWrapper}>
                  <Icon icon={'UserCircle'} className={menuTheme.syncCollabIcon} />
                  <span>{syncCollab.peers > 1 ? syncCollab.peers : syncCollab.rooms}</span>
                </div>
              )}
            </div>
          ),
        },
        {
          type: () => (
            <div
              className={`${menuTheme.syncClearWrapper} ${syncPending === 0 ? menuTheme.syncClearWrapperDisabled : ''}`}
              onClick={syncPending === 0 ? undefined : handleClearPendingMutations}
            >
              <Icon icon={'TrashCan'} className={menuTheme.syncCollabIcon} />
              <span className={menuTheme.syncClearLabel}>
                {syncPending > 0 ? `Clear pending mutations (${syncPending})` : 'No pending mutations'}
              </span>
            </div>
          ),
        },
        {
          type: () => (
            <div
              className={`${menuTheme.syncDiscardWrapper} ${discardDisabled ? menuTheme.syncDiscardWrapperDisabled : ''}`}
              onClick={discardDisabled ? undefined : handleDiscardClick}
            >
              <Icon icon={'TrashCan'} className={menuTheme.syncCollabIcon} />
              <span className={menuTheme.syncDiscardLabel}>
                {discarding ? 'Discarding local data…' : 'Discard local data'}
              </span>
            </div>
          ),
        },
        ...(syncConflicts.length ? [{
          type: () => (
            <div className={menuTheme.syncConflictWrapper} onClick={handleDismissConflicts}>
              <Icon icon={'Alert'} className={menuTheme.syncConflictIcon} />
              <span className={menuTheme.syncConflictLabel}>
                {syncConflicts.length === 1 ? '1 edit was' : `${syncConflicts.length} edits were`} not saved: changed
                elsewhere first, so the latest version is shown. Dismiss
              </span>
            </div>
          ),
        }] : []),
        ...roomHealthItems,
      ]
    : [];

  // this pattern's own menu, else the site's Default menu, else the theme's
  const themeMenuItems = resolveUserMenuItems(theme?.navOptions?.authMenu, liveMenus);
  let authMenuItems = themeMenuItems || [
    {
        name: 'Datasets',
        icon: 'Database',
        path: '/datasets',
        type: 'link'
    },
    {
        name: 'Manager',
        icon: 'Settings',
        path: `${baseUrl}/list`,
        type: 'link'
    }
  ]
  // copies: these items are the theme's own objects
  authMenuItems = authMenuItems.map(item => item?.path ? { ...item, type: 'link' } : item)
  // Per-item group gating (additive/BC): an item with `groups: ["AVAIL", …]` renders only
  // for users belonging to at least one of them. Items without `groups` show as always.
  authMenuItems = authMenuItems.filter(item =>
    !item?.groups?.length || (user?.groups || []).some(g => item.groups.includes(g))
  )

  const viewAsMenuItems = viewAsUser
    ? [
        { type: 'separator' },
        {
          type: () => (
            <div className={menuTheme.viewAsText ?? 'px-3 py-1 text-xs text-amber-700 font-medium truncate max-w-[200px]'}>
              Viewing as {viewAsUser.email}
            </div>
          )
        },
        {
          name: 'Exit View As',
          icon: 'X',
          onClick: () => setViewAsUser(null),
        },
      ]
    : isAdmin
      ? [
          { type: 'separator' },
          { name: 'View As User…', icon: 'Users', path: '/auth/manage/users', type: 'link' },
        ]
      : [];

  return (
    <>
      {!user?.authed ?
        <Link
          className={`${menuTheme.loginWrapper} ${menuTheme.loginLink}`}
          to="/auth/login"
          state={{ from: location?.pathname }}>
            <Icon icon={'Login'} className={menuTheme.loginIcon} />
            <span className={menuTheme.loginText || 'hidden'}>Sign in</span>
        </Link> :
        (
          <div className={menuTheme.authContainer}>
            <div className={menuTheme.authWrapper}>
              <NavigableMenu
                config={[
                  ...authMenuItems.map(menuItem => ({...menuItem, icon: menuItem.icon || 'PageRound'})),
                  { name: 'Account', path: '/auth/manage/profile', type: 'link', icon: 'User' },
                  ...viewAsMenuItems,
                  ...syncMenuItems,
                  { type: 'separator'},
                  { name: 'Sign out', path: '/auth/logout', type: 'link', icon: 'Logout' },
                ]}
                showTitle={false}
                activeStyle={navigableMenuActiveStyle}
              >
                <div className={menuTheme.userMenuWrapper}>
                  <UserMenu activeStyle={activeStyle} syncStatus={syncStatus} roomStale={roomHealth.status === 'stale' || syncConflicts.length > 0} />
                </div>
              </NavigableMenu>
              <EditControl activeStyle={activeStyle} />
            </div>
          </div>
        )
      }
      {/* Outside the dropdown: the menu closes on click, the modal must not. */}
      <DeleteModal
        title={'Discard local data'}
        prompt={discardPromptText}
        open={!!discardPrompt}
        setOpen={(v) => { if (!v && !discarding) setDiscardPrompt(null); }}
        onDelete={handleDiscardConfirm}
      />
    </>
  )
}
