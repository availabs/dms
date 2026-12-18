// Map thumbnails (owner decisions 2026-12-02):
//   - captured from the map when it's saved (the editor's MapLibre canvas — the editor's mapOptions set
//     `canvasContextAttributes.preserveDrawingBuffer`, MapLibre 5's spelling; without it the copy is blank);
//   - stored as a FILE in the maps pattern's own dmsEnv, one file per map, replaced on each save;
//   - the symbology saves only the file's URL (`thumbnail`); a map with none shows the default blank image.
// The file goes through the datasets file-upload route (dms-server dama/upload/file-upload-dms-route.js). A fixed
// `directory` per map makes every save overwrite the same stored file; the route still records each upload as a
// version of the map's "Map thumbnail <id>" source (a small row each, hidden from the default datasets list).
// Task: planning/shared/tasks/current/mapeditor-editor-themeable-and-v6-default-theme.md (Phase 2, C3).
import { get } from 'lodash-es'
import { authedFetch, getInstance } from "~/dms/packages/dms/src"

const WIDTH = 640
const HEIGHT = 400

// The editor's map canvas, center-cropped to 16:10 at 640 × 400, as a PNG Blob (or null if there's no map).
export function captureThumbnail(surfaceEl) {
  const source = surfaceEl?.querySelector?.('canvas.maplibregl-canvas');
  if (!source || !source.width || !source.height) return Promise.resolve(null);
  const out = document.createElement('canvas');
  out.width = WIDTH;
  out.height = HEIGHT;
  const scale = Math.max(WIDTH / source.width, HEIGHT / source.height);
  const w = WIDTH / scale, h = HEIGHT / scale;
  out.getContext('2d').drawImage(source, (source.width - w) / 2, (source.height - h) / 2, w, h, 0, 0, WIDTH, HEIGHT);
  return new Promise(resolve => out.toBlob(blob => resolve(blob), 'image/png'));
}

// The dmsEnv row's instance name (its type is `{site}|{name}:dmsenv`), which the upload route names sources under.
async function ownerInstance(falcor, app, dmsEnvId) {
  const res = await falcor.get(["dms", "data", app, "byId", dmsEnvId, "type"]);
  const type = get(res, ["json", "dms", "data", app, "byId", dmsEnvId, "type"]);
  return type ? getInstance(type) : null;
}

// Upload a thumbnail Blob for one map; resolves to the stored file's URL (with a version stamp, so a browser never
// shows the previous image from cache), or throws with a reason.
export async function uploadThumbnail({ blob, API_HOST, app, falcor, dmsEnvId, symbologyId, user }) {
  if (!blob) throw new Error('nothing to capture');
  if (!dmsEnvId) throw new Error('the maps pattern has no dmsEnv to store thumbnails in');
  const instance = await ownerInstance(falcor, app, dmsEnvId);
  if (!instance) throw new Error('could not read the maps pattern’s dmsEnv');

  const post = async (sourceId) => {
    const form = new FormData();
    form.append('owner_id', dmsEnvId);
    form.append('owner_instance', instance);
    form.append('owner_ref', `${app}+${instance}|source`);
    form.append('file_name', 'thumbnail.png');
    form.append('file_type', 'image/png');
    form.append('directory', `mapeditor-thumbnails/${app}/${symbologyId}`);
    form.append('description', `Thumbnail of map ${symbologyId}, captured on save by the map editor.`);
    form.append('categories', JSON.stringify([['Map thumbnails']]));
    if (sourceId) form.append('source_id', sourceId);
    else form.append('source_name', `Map thumbnail ${symbologyId}`);
    if (user?.id) form.append('user_id', user.id);
    form.append('file', blob, 'thumbnail.png');
    const res = await authedFetch(`${API_HOST}/dms-admin/${app}/file_upload`, { method: 'POST', body: form, user, app });
    return res.json();
  };

  let json = await post(null);
  // the map's thumbnail source already exists (any save after the first): add to it instead
  if (!json?.ok && json?.existing_source_id) json = await post(json.existing_source_id);
  if (!json?.ok || !json?.dl_url) throw new Error(json?.error || 'the upload failed');
  return `${json.dl_url}${json.dl_url.includes('?') ? '&' : '?'}v=${Date.now()}`;
}
