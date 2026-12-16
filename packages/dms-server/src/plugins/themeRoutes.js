'use strict';
/**
 * Theme drafts → plugin releases, over HTTP (agent-themes-from-chat.md, P3; the work is ./themeRelease.js).
 *
 *   GET  /_dms/themes/:app/drafts/:id/check            the draft's problems and warnings, as publish would find
 *                                                     them, the version a publish would make, the class count
 *   POST /_dms/themes/:app/drafts/:id/publish { version? }
 *                                                     build the draft into the plugin store as a new, immutable
 *                                                     version (D2, D3) and make it the plugin's current one. No
 *                                                     site changes: each site keeps the version it uses until it
 *                                                     is switched (POST /_dms/apps/:app/plugins/set)
 *   GET  /_dms/themes/:app/releases                   the theme plugins this site's drafts built
 *
 * Who may: whoever holds `manage-themes` on the site row of `:app` (`<app> Admin` always), judged here whatever
 * DMS_AUTH_MODE says, as the plugin routes judge `install-plugins`. Not the hub's `install-plugins`: that verb
 * guards code fetched from elsewhere, and a theme release holds no code (D1); `manage-themes` is the verb a site
 * already uses for its themes (rule 3: a site-level verb on the site row). The draft must be one of `:app`'s.
 */
const store = require('./store');
const release = require('./themeRelease');

const APP = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const parseJson = (v) => { if (typeof v !== 'string') return v || {}; try { return JSON.parse(v); } catch { return {}; } };
const kindOf = (type) => String(type || '').split('|').pop();

function registerThemeRoutes(app, { dir, controller, siteCan, requireUser } = {}) {
  const pluginsDir = () => dir || store.pluginsDir();
  if (!controller) controller = require('../routes/dms/dms.route').controller;
  if (!siteCan) siteCan = require('../routes/auth').siteCan;
  if (!requireUser) requireUser = require('../routes/auth/requestUser').requireUser;

  // the caller, if they hold manage-themes on the site; else null, answered
  const themer = async (req, res) => {
    const user = requireUser(req, res);
    if (!user) return null;
    if (!APP.test(req.params.app || '')) { res.status(400).json({ error: 'Bad app name' }); return null; }
    if (!(await siteCan(req.params.app, user, ['manage-themes']))) {
      res.status(403).json({ error: 'Not authorized: needs manage-themes on this site' });
      return null;
    }
    return user;
  };

  const draftOf = async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) { res.status(400).json({ error: 'Bad draft id' }); return null; }
    const [row] = await controller.getDataById([id], ['id', 'app', 'type', 'data'], req.params.app);
    if (!row || (row.app && row.app !== req.params.app) || kindOf(row.type) !== release.DRAFT_KIND) {
      res.status(404).json({ error: `No theme draft ${id} on ${req.params.app}` });
      return null;
    }
    return { id, type: row.type, data: parseJson(row.data) };
  };

  app.get('/_dms/themes/:app/drafts/:id/check', async (req, res) => {
    try {
      if (!(await themer(req, res))) return;
      const draft = await draftOf(req, res);
      if (!draft) return;
      const { problems, warnings, refs, classes } = release.checkDraft(draft.data, { publish: true });
      const owner = typeof draft.data.name === 'string' ? release.nameOwner(draft.data.name, pluginsDir()) : { versions: [] };
      if (owner.other || (owner.app && owner.app !== req.params.app)) problems.push(`The name ${draft.data.name} is taken on this server. Rename the draft.`);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: problems.length === 0, problems, warnings, name: draft.data.name || '', draft_id: draft.id,
        published_versions: owner.versions || [], next_version: release.nextVersion(owner.versions || []),
        classes: classes.length, files: Object.keys(parseJson(draft.data.files) || {}).length, refs,
      });
    } catch (e) { res.status(500).json({ error: e.message }); }
  });

  app.post('/_dms/themes/:app/drafts/:id/publish', async (req, res) => {
    try {
      const user = await themer(req, res);
      if (!user) return;
      const draft = await draftOf(req, res);
      if (!draft) return;
      const version = req.body && req.body.version ? String(req.body.version).trim() : undefined;
      const d = pluginsDir();
      const r = release.publishDraft({ draft: draft.data, draftId: draft.id, app: req.params.app, user, version, dir: d });
      // what new activations get; sites already on the plugin keep their version (no followCurrent)
      store.setCurrentVersion(r.name, r.version, d);
      try {
        // the hub's record of what is installed, as the URL installer keeps it (shown on its Plugins page)
        if (process.env.DMS_APP || process.env.VITE_DMS_APP) {
          await require('./routes').recordInstall(controller, { name: r.name, version: r.version, url: `theme_draft:${req.params.app}/${draft.id}`, user });
        }
      } catch (e) { console.warn(`[themes] ${r.name} ${r.version}: not recorded on the hub's plugin row: ${e.message}`); }
      console.log(`[themes] ${req.params.app}: published ${r.name} ${r.version} from draft ${draft.id}, by ${user.email || user.id}`);
      res.json({
        name: r.name, version: r.version, files: r.files, classes: r.classes,
        client_url: `/_dms/plugins/${r.name}/${r.version}/client.js`,
      });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message, ...(e.problems ? { problems: e.problems } : {}) });
    }
  });

  app.get('/_dms/themes/:app/releases', async (req, res) => {
    try {
      if (!(await themer(req, res))) return;
      res.setHeader('Cache-Control', 'no-store');
      res.json(release.releasesOf(req.params.app, pluginsDir()));
    } catch (e) { res.status(500).json({ error: e.message }); }
  });
}

/** The `theme_draft` write check, with the controller's lookup by name. */
function registerDraftWriteCheck({ controller } = {}) {
  const ctl = controller || require('../routes/dms/dms.route').controller;
  require('../routes/dms/write-checks').registerWriteCheck(release.DRAFT_KIND, release.draftWriteCheck(
    (app, type, name) => ctl.findByDataKey(app, [type], 'name', name).catch(() => null)));
}

module.exports = { registerThemeRoutes, registerDraftWriteCheck };
