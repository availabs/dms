import React, { useContext, useMemo } from 'react'
import { SymbologyContext } from '../../..'
import { MapEditorContext } from "../../../../context"
import { useNavigate } from 'react-router'
import { get, isEqual } from 'lodash-es'
import { LOCAL_STORAGE_KEY_BASE } from '../../..'
import { captureThumbnail, uploadThumbnail } from '../../../thumbnail'

const oldNameRegex = /^(.+?)([(](\d+)[)])?$/;
export const generateDefaultName = oldName => {
  const [, name,, num] = oldNameRegex.exec(oldName) || [];
  if (name && num) {
    return `${ name }(${ parseInt(num) + 1 })`;
  }
  return `${ oldName } (1)`;
}

// Everything the editor bar needs to know and do about the open map's unsaved changes. Used by the bar (the
// unsaved badge) and by the save button + its menu, so both read one definition of "modified".
// Saving writes the symbology (layers, plugins, plugin data) and the map's name + description, each only when it
// changed; discarding resets to the saved row; "save as new" creates a copy and opens it.
export function useSymbologySave() {
  const { app, type, useFalcor, baseUrl, API_HOST, dmsEnvId, user } = useContext(MapEditorContext);
  const { falcor } = useFalcor();
  const { state, setState, symbologies, params, surfaceRef } = useContext(SymbologyContext);
  const { id: symbologyId } = params;
  const navigate = useNavigate();

  const dbSymbology = useMemo(() => {
    return symbologies.find(s => +s.id === +symbologyId);
  }, [symbologies, symbologyId]);

  // A missing plugins / pluginData object and an empty one are the same map (rows store `{}`, the editor state may
  // omit the key) — otherwise every freshly opened map would read as modified.
  const isSymbologyChanged = useMemo(() => (
    !!state?.symbology?.layers && !!dbSymbology && (
      !isEqual(state?.symbology?.layers, dbSymbology?.symbology?.layers) ||
      !isEqual(state?.symbology?.plugins || {}, dbSymbology?.symbology?.plugins || {}) ||
      !isEqual(state?.symbology?.pluginData || {}, dbSymbology?.symbology?.pluginData || {})
    )
  ), [state, dbSymbology]);

  const isDetailsChanged = !!dbSymbology && (
    (state?.name ?? '') !== (dbSymbology?.name ?? '') ||
    (state?.description ?? '') !== (dbSymbology?.description ?? '') ||
    !isEqual(state?.categories || [], dbSymbology?.categories || [])
  );

  const isModified = !!symbologyId && (isSymbologyChanged || isDetailsChanged);

  // A new thumbnail of the map as it's framed now: captured, uploaded to the pattern's dmsEnv, its URL returned.
  const captureAndUpload = React.useCallback(async () => {
    const blob = await captureThumbnail(surfaceRef?.current);
    return uploadThumbnail({ blob, API_HOST, app, falcor, dmsEnvId, symbologyId, user });
  }, [surfaceRef, API_HOST, app, falcor, dmsEnvId, symbologyId, user]);

  // Save: the thumbnail first, then the row with its URL. A failed upload never stops the save — the map is saved
  // without a new thumbnail and the result says why ({ thumbnailError }).
  const save = React.useCallback(async ({ thumbnail = true } = {}) => {
    const edits = {};
    if (state?.symbology?.layers && dbSymbology?.symbology && !isEqual(state?.symbology, dbSymbology?.symbology)) {
      edits.symbology = state.symbology;
    }
    if (state?.name && state.name !== dbSymbology?.name) edits.name = state.name;
    if ((state?.description ?? '') !== (dbSymbology?.description ?? '')) edits.description = state.description ?? '';
    if (!isEqual(state?.categories || [], dbSymbology?.categories || [])) edits.categories = state.categories || [];
    if (!Object.keys(edits).length) return {};
    // the Maps List card's summary (mapeditor.format.js `layer_count` / `layer_names`), from the map as saved
    const layers = Object.values(state?.symbology?.layers || {});
    edits.layer_count = layers.length;
    edits.layer_names = [...new Set(layers.map(l => l?.name).filter(Boolean))];
    let thumbnailError = null;
    if (thumbnail) {
      try {
        edits.thumbnail = await captureAndUpload();
        setState(draft => { draft.thumbnail = edits.thumbnail });
      } catch (e) {
        thumbnailError = e?.message || 'the thumbnail upload failed';
      }
    }
    await falcor.call(["dms", "data", "edit"], [app, symbologyId, edits]);
    await falcor.invalidate(["dms", "data", app, "byId", symbologyId]);
    return { thumbnailError };
  }, [falcor, app, symbologyId, state, dbSymbology, captureAndUpload, setState]);

  // Thumbnail only (Map details): capture now and store, or go back to the default blank image. Written at once.
  const setThumbnail = React.useCallback(async (capture) => {
    const url = capture ? await captureAndUpload() : '';
    await falcor.call(["dms", "data", "edit"], [app, symbologyId, { thumbnail: url }]);
    await falcor.invalidate(["dms", "data", app, "byId", symbologyId]);
    setState(draft => { draft.thumbnail = url });
    return url;
  }, [captureAndUpload, falcor, app, symbologyId, setState]);

  const discard = React.useCallback(() => {
    window.localStorage.setItem(LOCAL_STORAGE_KEY_BASE + `${ symbologyId }`, JSON.stringify(dbSymbology));
    setState(dbSymbology);
  }, [symbologyId, dbSymbology, setState]);

  const saveAs = React.useCallback(name => {
    window.localStorage.setItem(LOCAL_STORAGE_KEY_BASE + `${ symbologyId }`, JSON.stringify(dbSymbology));
    const layers = Object.values(state?.symbology?.layers || {});
    let newSymbology = JSON.stringify({
      ...state, name,
      layer_count: layers.length,
      layer_names: [...new Set(layers.map(l => l?.name).filter(Boolean))],
    });
    Object.keys(state.symbology.layers).forEach(oldLayerId => {
      const newLayerId = Math.random().toString(36).replace(/[^a-z]+/g, '');
      newSymbology = newSymbology.replaceAll(oldLayerId, newLayerId);
    });
    return falcor.call(["dms", "data", "create"], [app, type, newSymbology])
      .then(res => {
        const dataIdPath = ["json", "dms", "data", "byId"];
        const [dataId] = Object.keys(get(res, dataIdPath, {}));
        if (dataId) {
          setState(get(res, [...dataIdPath, dataId, "data"]));
          navigate(`${ baseUrl }/edit/${ dataId }`);
        }
      });
  }, [falcor, app, type, state, symbologyId, dbSymbology, baseUrl, setState, navigate]);

  return { isModified, save, discard, saveAs, setThumbnail };
}
