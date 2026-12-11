import React, {useContext, useEffect, useState} from "react";
import {ThemeContext, getComponentTheme} from "../useTheme";
import {cloneDeep} from "lodash-es";
import {permissionsTheme as defaultPermissionsTheme} from "./Permissions.theme";
import {reachOf} from "../../dms-manager/auth/judge";
import {useServerCapabilities} from "../../utils/serverCapabilities";

const parseIfJSON = strValue => {
    try {
        return JSON.parse(strValue)
    } catch (e) {
        return strValue
    }
}

// The four `reach` presets (dms-server routes/auth; planning/tasks/current/auth-reach.md). The raw
// switches stay in the data: `reach: { inherit: false }` / `{ override: false }`, both on when absent.
const REACH_PRESETS = [
    {key: 'normal',  label: 'Normal',                  inherit: true,  override: true},
    {key: 'named',   label: 'Only people named here',  inherit: false, override: true},
    {key: 'hidden',  label: 'Hidden from site admins', inherit: true,  override: false},
    {key: 'private', label: 'Private',                 inherit: false, override: false},
]

const defaultPermissionsDomain = [
    {label: '*', value: '*'},
    {label: 'create', value: 'create'},
    {label: 'update', value: 'update'},
]

export default function Permissions ({
    value, inheritedValue, user, getUsers, getGroups, onChange,
    permissionDomain = defaultPermissionsDomain,
    defaultPermission = [],
    // optional chrome (all callers work without them):
    heading = 'Access',            // label above the grants
    inheritedFrom = 'the parent',  // "Inherited from {inheritedFrom}"
    summary = null,                // node rendered first (the page pane's "who can do what")
    // `reach` switches this row may set: both by default; a pattern row passes ['inherit'] (the server
    // refuses `override: false` there), a site row []. Shown only when the server supports `reach`
    // (utils/serverCapabilities.js); `reachSupported` overrides that reading.
    reachSwitches = ['inherit', 'override'],
    reachSupported,
}) {
    const { UI, theme: themeFromContext = {} } = useContext(ThemeContext) || {};
    const permissionsTheme = { ...defaultPermissionsTheme, ...getComponentTheme(themeFromContext, 'permissions') };
    const { MultiSelect, Button, ColumnTypes, Icon, FieldLabel } = UI;
    const [users, setUsers] = React.useState([]);
    const [groups, setGroups] = React.useState([]);
    const [tmpValue, setTmpValue] = useState(parseIfJSON(value));
    const inheritedParsedValue = parseIfJSON(inheritedValue);

    useEffect(() => {
        async function load() {
            if (!user?.token) return;

            const users = await getUsers({user});
            const groups = await getGroups({user});

            setUsers(users?.users || []);
            setGroups(groups?.groups || [])
        }

        load();
    }, []);

    const applyChanges = value => {
        // if current user or one of its groups isn't included in newAuth, add current user with * permission
        const newAuth = Object.assign({users: {}, groups: {}}, cloneDeep(value));
        const isEmptyAuth = !Object.keys(newAuth.users).length && !Object.keys(newAuth.groups).length
        const currentUserHasPermissions = Array.isArray(newAuth.users[user.id]) && newAuth.users[user.id].length;
        const currentUserGroupHasPermissions = user.groups.some(g => g !== 'public' && Array.isArray(newAuth.groups[g]) && newAuth.groups[g].length);

        if (!isEmptyAuth && !currentUserHasPermissions && !currentUserGroupHasPermissions) {
            newAuth.users[user.id] = ['*'];
        }
        setTmpValue(newAuth)
        // an object, not a JSON string: grants are stored as JSON (dms-server routes/auth/grants.js storedGrants)
        onChange(newAuth)
    }

    // ---- reach: what reaches this row without naming anyone on it
    const capabilities = useServerCapabilities();
    const canSetReach = (reachSupported ?? capabilities.reach === true) && reachSwitches.length > 0;
    const reach = reachOf(tmpValue && typeof tmpValue === 'object' ? tmpValue : null);
    const presets = REACH_PRESETS.filter(p => (p.inherit || reachSwitches.includes('inherit')) && (p.override || reachSwitches.includes('override')));
    const activePreset = REACH_PRESETS.find(p => p.inherit === reach.inherit && p.override === reach.override);
    const setReach = ({inherit = reach.inherit, override = reach.override}) => {
        const newAuth = Object.assign({users: {}, groups: {}}, cloneDeep(tmpValue));
        // `view: false` is the older spelling of `inherit: false`: one switch, so it goes with it
        if (inherit) delete newAuth.view;
        const next = {...(inherit ? {} : {inherit: false}), ...(override ? {} : {override: false})};
        // an empty object, not a missing key, once a reach was stored: the server keeps a stored
        // reach that a save leaves out (grants.js carryReach), so clearing it must be said
        if (Object.keys(next).length || 'reach' in newAuth) newAuth.reach = next;
        applyChanges(newAuth);
    };

    const inheritedUsers = inheritedParsedValue?.users || {};
    const inheritedGroups = inheritedParsedValue?.groups || {};
    // The users list only loads for accounts allowed to list users; fall back
    // to the id so a grant row is never blank.
    const userLabel = userId => users.find(u => +u.id === +userId)?.email || `user ${userId}`;

    const disableInheritedUser = userId => {
        const newAuth = Object.assign({users: {}, groups: {}}, cloneDeep(tmpValue));
        newAuth.users = {...(newAuth.users || {}), [userId]: []};
        applyChanges(newAuth);
    }

    const undoDisableUser = userId => {
        const newAuth = cloneDeep(tmpValue);
        delete newAuth.users[userId];
        applyChanges(newAuth);
    }

    const disableInheritedGroup = groupName => {
        const newAuth = Object.assign({users: {}, groups: {}}, cloneDeep(tmpValue));
        newAuth.groups = {...(newAuth.groups || {}), [groupName]: []};
        applyChanges(newAuth);
    }

    const undoDisableGroup = groupName => {
        const newAuth = cloneDeep(tmpValue);
        delete newAuth.groups[groupName];
        applyChanges(newAuth);
    }


    // One editor for every grant row (own or inherited): the permission-domain multiselect, as pills.
    const setGrant = (kind, key, perms) => {
        const clonedValue = cloneDeep(tmpValue);
        applyChanges({...clonedValue, [kind]: {...(clonedValue?.[kind] || {}), [key]: perms}});
    };
    const permEditor = (kind, key, perms) => (
        <div className={permissionsTheme.valueEditorWrapper}>
            <ColumnTypes.multiselect.EditComp
                activeStyle={permissionsTheme.permEditorStyle}
                value={perms}
                multiple={true}
                options={permissionDomain}
                onChange={e => setGrant(kind, key, e)}/>
        </div>
    );
    const removeGrant = (kind, key) => {
        const newAuth = cloneDeep(tmpValue);
        delete newAuth[kind][key];
        applyChanges(newAuth);
    };

    const ownGroups = Object.entries(tmpValue?.groups || {}).filter(([name]) => !(name in inheritedGroups));
    const ownUsers = Object.entries(tmpValue?.users || {}).filter(([userId]) => !(userId in inheritedUsers));
    const inheritedRows = [
        ...Object.entries(inheritedGroups).map(([key, perms]) => ({kind: 'groups', key, label: key, perms})),
        ...Object.entries(inheritedUsers).map(([key, perms]) => ({kind: 'users', key, label: userLabel(key), perms})),
    ].map(row => {
        const hasOverride = row.key in (tmpValue?.[row.kind] || {});
        const isDisabled = hasOverride && (tmpValue[row.kind][row.key] || []).length === 0;
        return {...row, hasOverride, isDisabled, effective: hasOverride ? (tmpValue[row.kind][row.key] || []) : row.perms};
    });
    const disabledCount = inheritedRows.filter(r => r.isDisabled).length;
    const disableInherited = row => row.kind === 'users' ? disableInheritedUser(row.key) : disableInheritedGroup(row.key);
    const undoInherited = row => row.kind === 'users' ? undoDisableUser(row.key) : undoDisableGroup(row.key);

    return (
        <div className={permissionsTheme.componentWrapper}>
            {summary}

            <div className={permissionsTheme.headerRow}>
                <FieldLabel activeStyle={permissionsTheme.selectLabelStyle} text={heading} />
                <div className={permissionsTheme.addAccessWrapper}>
                    <MultiSelect activeStyle='addAccess'
                            placeholder='+ group'
                            singleSelectOnly
                            searchable={true}
                            options={[{label: 'Add group access', value: undefined}, ...groups
                                .filter(g => !(g.name in inheritedGroups))
                                .map(g => ({label: g.name, value: g.name}))]}
                            onChange={v => setGrant('groups', v, defaultPermission || [])}
                    />
                </div>
                <div className={permissionsTheme.addAccessWrapper}>
                    <MultiSelect activeStyle='addAccess'
                            placeholder='+ person'
                            singleSelectOnly
                            searchable={true}
                            options={[{label: 'Add user access', value: undefined}, ...users
                                .filter(u => !(u.id in inheritedUsers))
                                .map(u => ({label: u.email, value: u.id}))]}
                            onChange={v => setGrant('users', v, defaultPermission || [])}
                    />
                </div>
            </div>

            {canSetReach &&
                <div className={permissionsTheme.reachWrapper}>
                    <div className={permissionsTheme.reachPresets} role="radiogroup" aria-label="Visibility">
                        {presets.map(p => (
                            <Button key={p.key}
                                    activeStyle={activePreset?.key === p.key ? permissionsTheme.reachPresetActiveStyle : permissionsTheme.reachPresetStyle}
                                    role="radio" aria-checked={activePreset?.key === p.key}
                                    onClick={() => setReach(p)}>
                                {p.label}
                            </Button>
                        ))}
                    </div>
                    <div className={permissionsTheme.reachSwitches}>
                        {reachSwitches.includes('inherit') &&
                            <div className={permissionsTheme.reachSwitchRow}>
                                <UI.Switch size='small' enabled={reach.inherit} setEnabled={v => setReach({inherit: v})} label='Use access from above' />
                                <span className={permissionsTheme.reachSwitchLabel}>Use access from above</span>
                            </div>}
                        {reachSwitches.includes('override') &&
                            <div className={permissionsTheme.reachSwitchRow}>
                                <UI.Switch size='small' enabled={reach.override} setEnabled={v => setReach({override: v})} label='Let site admins in' />
                                <span className={permissionsTheme.reachSwitchLabel}>Let site admins in</span>
                            </div>}
                    </div>
                    {!reach.override &&
                        <div className={permissionsTheme.reachWarning} role="note">Site admins can't open or recover this.</div>}
                </div>
            }

            <div className={permissionsTheme.grantList}>
                {!ownGroups.length && !ownUsers.length &&
                    <div className={permissionsTheme.emptyText}>No grants here yet — add a group or a person.</div>}
                {[...ownGroups.map(([key, perms]) => ({kind: 'groups', key, label: key, icon: 'Group', perms})),
                  ...ownUsers.map(([key, perms]) => ({kind: 'users', key, label: userLabel(key), icon: 'User', perms}))]
                    .map(row => (
                        <div className={permissionsTheme.grantRow} key={`permissions_${row.kind}_${row.key}`}>
                            <div className={permissionsTheme.grantHead}>
                                <Icon icon={row.icon} className={permissionsTheme.grantIcon}/>
                                <div className={permissionsTheme.title} title={row.label}>{row.label}</div>
                                <Button activeStyle='iconRowDanger'
                                        title='Remove grant' aria-label='Remove grant'
                                        onClick={() => removeGrant(row.kind, row.key)}>
                                    <Icon icon='TrashCan' className={permissionsTheme.removeIcon}/>
                                </Button>
                            </div>
                            {permEditor(row.kind, row.key, row.perms)}
                        </div>
                    ))}
            </div>

            {inheritedRows.length > 0 &&
                <details className={permissionsTheme.inheritedWrap}>
                    <summary className={permissionsTheme.inheritedSummary}>
                        <span className={permissionsTheme.inheritedSummaryLabel}>Inherited from {inheritedFrom}</span>
                        <span className={permissionsTheme.inheritedSummaryCount}>
                            {inheritedRows.length}{disabledCount ? ` · ${disabledCount} disabled` : ''}
                        </span>
                        <Icon icon='CaretDown' className={permissionsTheme.inheritedSummaryIcon}/>
                    </summary>
                    {inheritedRows.map(row => (
                        <div className={permissionsTheme.inheritedRow} key={`permissions_inherited_${row.kind}_${row.key}`}>
                            <div className={permissionsTheme.inheritedHead}>
                                <div className={row.isDisabled ? permissionsTheme.inheritedNameDisabled : permissionsTheme.inheritedName}
                                     title={row.label}>{row.label}</div>
                                {row.isDisabled && <span className={permissionsTheme.disabledLabel}>disabled here</span>}
                                {row.hasOverride && !row.isDisabled && <span className={permissionsTheme.overriddenLabel}>changed here</span>}
                                {!row.isDisabled &&
                                    <Button activeStyle={permissionsTheme.inheritedActionStyle} onClick={() => disableInherited(row)}>disable here</Button>}
                                {row.hasOverride &&
                                    <Button activeStyle={permissionsTheme.inheritedActionQuietStyle} onClick={() => undoInherited(row)}>
                                        {row.isDisabled ? 'undo' : 'reset'}
                                    </Button>}
                            </div>
                            {!row.isDisabled && permEditor(row.kind, row.key, row.effective)}
                        </div>
                    ))}
                </details>
            }
        </div>
    )
}
