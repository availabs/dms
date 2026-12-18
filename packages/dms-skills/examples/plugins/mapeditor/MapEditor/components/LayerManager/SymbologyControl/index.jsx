import { useContext, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { SymbologyContext } from '../../..'
import { MapEditorContext } from '../../../../context'

import { SelectSymbology } from '../SymbologySelector';
import { set } from 'lodash-es'
import { CreateSymbologyMenu, SymbologyControlMenu, SaveChangesMenu } from './components'
import { useSymbologySave } from './useSymbologySave'
import MapCategoriesEditor from './MapCategoriesEditor'
import { ThemeContext, useAuth } from "~/dms/packages/dms/src"
import mapeditorFormat from '../../../../mapeditor.format'
import { mapAccess } from '../../../access'
import blankThumbnail from '../../../../assets/map-thumbnail-blank.svg'
import { symbologyControlTheme } from './SymbologyControl.theme'

export const INITIAL_NEW_MAP_MODAL_STATE = {
  open: false,
  symbologyId: null
};

// Map details: Details (name, description) and, for someone who may edit the map, Access — the map's own View /
// Edit grants over the pattern's (owner decisions 2026-12-02; the server judges them by the format's
// `rules.symbology`). Details edits go into the editor state and are written by save; Access is written at once, as
// a datasets source's Access is, because grants aren't part of the map's draft.
function MapDetailsModal({ open, setOpen, initialTab = 'details', canEdit }) {
  const { state, setState, params } = useContext(SymbologyContext);
  const { app, useFalcor, authPermissions: patternAuthPermissions, user } = useContext(MapEditorContext) || {};
  const { falcor } = useFalcor();
  const { AuthAPI } = useAuth() || {};
  const { UI, theme } = useContext(ThemeContext) || {};
  const { Modal, Button, Permissions } = UI || {};
  const t = { ...symbologyControlTheme, ...(theme?.mapeditor?.symbologyControl || {}) };
  const [tab, setTab] = useState(initialTab);
  useEffect(() => { if (open) setTab(initialTab) }, [open, initialTab]);
  const authAttr = mapeditorFormat.attributes.find(a => a.key === 'authPermissions');
  const { setThumbnail } = useSymbologySave();
  const [thumbBusy, setThumbBusy] = useState(false);
  const [thumbError, setThumbError] = useState(null);
  const runThumbnail = capture => {
    setThumbBusy(true); setThumbError(null);
    setThumbnail(capture)
      .catch(e => setThumbError(`Couldn't store the thumbnail: ${e?.message || 'upload failed'}`))
      .finally(() => setThumbBusy(false));
  };

  const saveAccess = newAuth => {
    setState(draft => { set(draft, 'authPermissions', newAuth) });
    return falcor.call(["dms", "data", "edit"], [app, params.id, { authPermissions: newAuth }])
      .then(() => falcor.invalidate(["dms", "data", app, "byId", params.id]));
  };

  const tabs = [['details', 'Details'], ...(canEdit ? [['access', 'Access']] : [])];

  return (
    <Modal open={open} setOpen={setOpen}>
      <h3 className={t.detailsTitle}>{state?.name || 'Map details'}</h3>
      <div role='tablist' className={t.detailsTabs}>
        {tabs.map(([key, label]) => (
          <button key={key} type='button' role='tab' aria-selected={tab === key} onClick={() => setTab(key)}
            className={`${t.detailsTab} ${tab === key ? t.detailsTabActive : t.detailsTabInactive}`}>
            {key === 'access' && <UI.Icon icon='Lock' className={t.detailsTabIcon} />}{label}
          </button>
        ))}
      </div>
      {tab === 'details' && (
        <div className={t.detailsBody}>
          <div>
            <label className={t.fieldLabel} htmlFor='mapeditor-map-name'>name</label>
            <input
              id='mapeditor-map-name'
              className={t.field}
              value={state?.name || ''}
              disabled={!canEdit}
              onChange={e => setState(draft => { set(draft, 'name', e.target.value) })}
            />
          </div>
          <div>
            <label className={t.fieldLabel} htmlFor='mapeditor-map-description'>description</label>
            <textarea
              id='mapeditor-map-description'
              rows={3}
              className={t.textarea}
              value={state?.description || ''}
              disabled={!canEdit}
              onChange={e => setState(draft => { set(draft, 'description', e.target.value) })}
            />
          </div>
          <div>
            <span className={t.fieldLabel}>categories</span>
            <MapCategoriesEditor
              categories={state?.categories}
              disabled={!canEdit}
              onChange={cats => setState(draft => { set(draft, 'categories', cats) })}
            />
            <p className={t.detailsNote}>Places the map in the maps list, the same way a dataset&rsquo;s categories do.</p>
          </div>
          <p className={t.detailsNote}>Changes here are saved with the map.</p>
          <div>
            <span className={t.fieldLabel}>thumbnail</span>
            <div className={t.thumbnailFrame}>
              <img src={state?.thumbnail || blankThumbnail} alt={state?.thumbnail ? `Thumbnail of ${state?.name || 'this map'}` : 'No thumbnail yet'} className={state?.thumbnail ? t.thumbnailImage : t.thumbnailBlankImage} />
            </div>
            <p className={t.detailsNote}>Captured from the map each time it&rsquo;s saved, and stored as a file; the map keeps only its address.</p>
            {canEdit && (
              <div className={t.thumbnailActions}>
                <Button activeStyle='linkProse' disabled={thumbBusy} onClick={() => runThumbnail(true)}>
                  <UI.Icon icon='Refresh' className={t.detailsTabIcon} />{thumbBusy ? 'capturing…' : 'capture the current view'}
                </Button>
                <Button activeStyle='linkProse' disabled={thumbBusy || !state?.thumbnail} onClick={() => runThumbnail(false)}>
                  <UI.Icon icon='Trash' className={t.detailsTabIcon} />use the default image
                </Button>
              </div>
            )}
            {thumbError && <p className={t.thumbnailError}>{thumbError}</p>}
          </div>
        </div>
      )}
      {tab === 'access' && canEdit && (
        <div className={t.detailsBody}>
          <p className={t.detailsNote}>View opens the Map View and lists the map; Edit opens it in the editor and changes who has access. Viewers also need View on each layer&rsquo;s source to see its data.</p>
          <Permissions
            value={state?.authPermissions}
            inheritedValue={patternAuthPermissions}
            user={user}
            getUsers={AuthAPI?.getUsers}
            getGroups={AuthAPI?.getGroups}
            permissionDomain={authAttr?.permissionDomain}
            defaultPermission={['view-page']}
            heading='on this map'
            inheritedFrom='the maps pattern'
            onChange={saveAccess}
          />
        </div>
      )}
      <div className={t.dialogFooter}>
        <Button activeStyle='primary' onClick={() => setOpen(false)}>done</Button>
      </div>
    </Modal>
  );
}

// The editor bar: one 32px strip across the top of the editor (design: mapeditor-editor.html). It carries the open
// map — maps link, name (opens Map details), the unsaved badge — and its actions: open another map, new map, view,
// delete, save. With no map open it offers to open or create one.
function SymbologyControl () {
  const { state, params } = useContext(SymbologyContext);
  const { app, baseUrl, user, authPermissions: patternAuthPermissions, siteAuthPermissions } = useContext(MapEditorContext) || {};
  const { canEdit } = mapAccess({ user, app, patternAuthPermissions, siteAuthPermissions, mapAuthPermissions: state?.authPermissions });
  const { id: symbologyId } = params;
  const { UI, theme } = useContext(ThemeContext) || {};
  const { Button, Icon } = UI || {};
  const t = { ...symbologyControlTheme, ...(theme?.mapeditor?.symbologyControl || {}) };
  const { isModified } = useSymbologySave();

  const [newMapModalState, setNewMapModalState] = useState(INITIAL_NEW_MAP_MODAL_STATE);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsTab, setDetailsTab] = useState('details');
  const openDetails = tab => { setDetailsTab(tab); setDetailsOpen(true); };
  // `edit/:id?details=details|access` opens Map details on that tab (the Map View's "Manage access", the Maps
  // List card menu's Details / Access), then drops the param so a reload doesn't reopen it.
  const [searchParams, setSearchParams] = useSearchParams();
  const detailsParam = searchParams.get('details');
  useEffect(() => {
    if (!symbologyId || !['details', 'access'].includes(detailsParam)) return;
    setDetailsTab(detailsParam);
    setDetailsOpen(true);
    setSearchParams(p => { p.delete('details'); return p; }, { replace: true });
  }, [symbologyId, detailsParam, setSearchParams]);
  const openPicker = () => setNewMapModalState({ ...newMapModalState, open: true });

  return (
    <div className={t.bar}>
      <Link to={baseUrl || '/'} title='All maps' className={t.mapsLink}>
        <Icon icon='Map' className={t.mapsIcon} />
      </Link>
      <span className={t.separator}>/</span>
      {symbologyId ? (
        <button type='button' onClick={() => openDetails('details')} title='Map details: name, description, access' className={t.nameButton}>
          <span className={t.nameText}>{state?.name || 'Untitled map'}</span>
          <Icon icon='Pencil' className={t.nameIcon} />
        </button>
      ) : (
        <button type='button' onClick={openPicker} className={t.nameButton}>
          <span className={t.namePlaceholder}>Open a map, or create one</span>
        </button>
      )}
      {symbologyId && !canEdit && (
        <span title="You can view this map but not edit it" className={t.viewOnly}><Icon icon='Lock' className={t.viewOnlyIcon} />view only</span>
      )}
      {isModified && canEdit && (
        <span title='This map has unsaved changes' className={t.unsaved}><span className={t.unsavedDot} />unsaved</span>
      )}
      <span className={t.spacer} />

      <Button activeStyle='iconRow' title='Open another map' onClick={openPicker}>
        <Icon icon='Folder' className={t.actionIcon} />
      </Button>
      <CreateSymbologyMenu
        className={t.menuTrigger}
        button={<Button activeStyle='iconRow' title='New map'><Icon icon='Plus' className={t.actionIcon} /></Button>}
      />
      {symbologyId && (
        <>
          <Link to={`${baseUrl}/view/${symbologyId}`} title='Open the Map View' className={t.iconLink}>
            <Icon icon='Eye' className={t.actionIcon} />
          </Link>
          {canEdit && (
            <>
              <Button activeStyle='iconRow' title='Access: who can view and edit this map' onClick={() => openDetails('access')}>
                <Icon icon='Lock' className={t.actionIcon} />
              </Button>
              <SymbologyControlMenu
                className={t.menuTrigger}
                button={<Button activeStyle='iconRowDanger' title='Delete this map'><Icon icon='Trash' className={t.actionIcon} /></Button>}
              />
              <span className={t.divider} />
              <SaveChangesMenu />
            </>
          )}
        </>
      )}

      <SelectSymbology
        modalState={newMapModalState}
        setModalState={setNewMapModalState}
      />
      {symbologyId && <MapDetailsModal open={detailsOpen} setOpen={setDetailsOpen} initialTab={detailsTab} canEdit={canEdit} />}
    </div>
  )
}

export default SymbologyControl;
