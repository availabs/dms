/* eslint-disable react/prop-types -- the plugin declares no PropTypes (props are documented beside each component) */
// The Maps List's dialogs: delete a map, make a new one, and the pattern's settings (hidden categories, task D4).
// Each write refreshes the list through `onDone`. Design: design_system_v6/pages/mapeditor-maps.html (delete · confirm)
// and mapeditor-editor-dialogs.html (new map). Task: mapeditor-map-view-and-maps-list-pages.md (Phase 2).
import { useContext, useState } from "react";
import { useNavigate } from "react-router";
import { get } from "lodash-es";
import { ThemeContext } from "~/dms/packages/dms/src";
import { MapEditorContext } from "../../context";
import { mapsListTheme } from "./MapsList.theme";
import { LOCAL_STORAGE_KEY_BASE } from "./mapsList";

// Delete, as the editor's delete (SymbologyControlMenu.jsx) does it: the row, then the editor's local draft.
export function DeleteMapModal({ map, setMap, onDone }) {
  const { UI, theme } = useContext(ThemeContext) || {};
  const t = { ...mapsListTheme, ...(theme?.mapeditor?.mapsList || {}) };
  const { app, type, falcor } = useContext(MapEditorContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const close = () => { setMap(null); setError(''); };

  const remove = async () => {
    setBusy(true);
    setError('');
    try {
      await falcor.call(["dms", "data", "delete"], [app, type, map.id]);
      try { window.localStorage.removeItem(LOCAL_STORAGE_KEY_BASE + `${map.id}`); } catch { /* storage blocked */ }
      onDone({ deleted: map.id });
      close();
    } catch (e) {
      setError(e?.message || 'The map could not be deleted.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <UI.Modal open={!!map} setOpen={open => { if (!open) close(); }}>
      <div className={t.dialog}>
        <div className={t.deleteHeader}>
          <span className={t.deleteIconWrap}><UI.Icon icon='Trash' className={t.deleteIcon} /></span>
          <div>
            <h2 className={t.dialogTitle}>Delete “{map?.name}”?</h2>
            <p className={t.dialogText}>The map is deleted. Its layers&rsquo; datasets are not touched.</p>
          </div>
        </div>
        {error ? <p className={t.dialogError}>{error}</p> : null}
        <div className={t.dialogFooter}>
          <UI.Button activeStyle='action' onClick={close}>cancel</UI.Button>
          <UI.Button activeStyle='dangerSolid' disabled={busy} onClick={remove}>{busy ? 'deleting…' : 'delete map'}</UI.Button>
        </div>
      </div>
    </UI.Modal>
  );
}

// New map: the editor's create flow (CreateSymbologyMenu.jsx — not reused as is: it writes the editor's
// SymbologyContext, which this page doesn't have). Creates an empty map, then opens it in the editor.
export function NewMapModal({ open, setOpen }) {
  const { UI, theme } = useContext(ThemeContext) || {};
  const t = { ...mapsListTheme, ...(theme?.mapeditor?.mapsList || {}) };
  const { app, type, falcor, baseUrl } = useContext(MapEditorContext);
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const close = () => { setOpen(false); setName(''); setError(''); };

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await falcor.call(["dms", "data", "create"], [app, type, {
        name, description: '', categories: [], layer_count: 0, layer_names: [], symbology: { layers: {} },
      }]);
      const [id] = Object.keys(get(res, ["json", "dms", "data", "byId"], {}));
      if (!id) throw new Error('The map could not be created.');
      close();
      navigate(`${baseUrl}/edit/${id}`);
    } catch (e) {
      setError(e?.message || 'The map could not be created.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <UI.Modal open={open} setOpen={o => { if (!o) close(); }}>
      <div className={t.dialog}>
        <h3 className={t.dialogTitle}>New map</h3>
        <p className={t.dialogText}>Starts empty. The first layer you add sets the starting view.</p>
        <div className={t.dialogBody}>
          <label className={t.fieldLabel} htmlFor='mapslist-new-map-name'>map name</label>
          <input id='mapslist-new-map-name' value={name} autoFocus
            onChange={e => setName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && name.trim().length >= 4 && !busy) create(); }}
            className={t.field} placeholder='e.g. Flood exposure by municipality' />
        </div>
        {error ? <p className={t.dialogError}>{error}</p> : null}
        <div className={t.dialogFooter}>
          <UI.Button activeStyle='action' onClick={close}>cancel</UI.Button>
          <UI.Button activeStyle='primary' disabled={busy || name.trim().length < 4} onClick={create}>
            {busy ? 'creating…' : 'create map'}
          </UI.Button>
        </div>
      </div>
    </UI.Modal>
  );
}

// Settings: which top-level categories the list hides (the pattern row's `filtered_categories`, task D4). Hidden
// maps leave "All maps"; authors still reach them at the end of the rail, or with "show hidden".
export function SettingsModal({ open, setOpen, categories, hidden, onSaved }) {
  const { UI, theme } = useContext(ThemeContext) || {};
  const t = { ...mapsListTheme, ...(theme?.mapeditor?.mapsList || {}) };
  const { app, falcor, patternId } = useContext(MapEditorContext);
  const [picked, setPicked] = useState(() => new Set(hidden));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const close = () => { setOpen(false); setError(''); };
  const toggle = name => setPicked(prev => {
    const next = new Set(prev);
    if (next.has(name)) next.delete(name); else next.add(name);
    return next;
  });

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const filtered_categories = [...picked].sort();
      await falcor.call(["dms", "data", "edit"], [app, patternId, { filtered_categories }]);
      await falcor.invalidate(["dms", "data", app, "byId", patternId]);
      onSaved(filtered_categories);
      close();
    } catch (e) {
      setError(e?.message || 'The settings could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <UI.Modal open={open} setOpen={o => { if (!o) close(); }}>
      <div className={t.dialog}>
        <h3 className={t.dialogTitle}>Hidden categories</h3>
        <p className={t.dialogText}>Maps in a hidden category leave “All maps” and the rail. Authors still find them at the end of the rail, or with “show hidden”.</p>
        <div className={t.dialogBody}>
          {categories.length ? (
            <div className={t.settingsList}>
              {categories.map(name => (
                <UI.Button key={name} activeStyle={picked.has(name) ? 'chipOn' : 'chip'} aria-pressed={picked.has(name)}
                  onClick={() => toggle(name)}>
                  {picked.has(name) ? <UI.Icon icon='EyeOff' className={t.settingsChipIcon} /> : null}{name}
                </UI.Button>
              ))}
            </div>
          ) : <p className={t.settingsEmpty}>No map has a category yet.</p>}
          <p className={t.settingsNote}>Hidden: {picked.size ? [...picked].sort().join(', ') : 'none'}.</p>
        </div>
        {error ? <p className={t.dialogError}>{error}</p> : null}
        <div className={t.dialogFooter}>
          <UI.Button activeStyle='action' onClick={close}>cancel</UI.Button>
          <UI.Button activeStyle='primary' disabled={busy} onClick={save}>{busy ? 'saving…' : 'save'}</UI.Button>
        </div>
      </div>
    </UI.Modal>
  );
}
