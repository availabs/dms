import React, { useContext, useEffect, useState } from "react";
import { Link, useRevalidator } from "react-router";
import { useFalcor } from "@availabs/avl-falcor";
import { AdminContext, ThemeContext, getInstance, getSourceIdsBySlug } from "~/dms/packages/dms/src";
import { installQa, loadQaChangeHistoryPlan } from "../install";
import { QA_DATASETS, qaDatasetSlug } from "../datasets";
import { qaConfigureTheme } from "./configureTab.theme";

// The site row, as the admin's Overview loads it (patterns/admin/.../default/settings.jsx).
async function loadSiteData(apiLoad, app, siteType) {
  const items = await apiLoad({ format: { app, type: siteType, attributes: [] }, children: [{ action: 'list', path: '/*' }] }, '/');
  return items?.[0] || null;
}

// The site's patterns, expanded (name, base_url, type, pattern_type, dmsEnvId).
async function loadSitePatterns(apiLoad, app, siteType) {
  const items = await apiLoad({
    format: { app, type: siteType, attributes: [{ key: 'patterns', type: 'dms-format', isArray: true, format: `${app}+pattern` }] },
    children: [{ action: 'list', path: '/*' }],
  }, '/');
  return items?.[0]?.patterns || [];
}

// A QA install's datasets: one row each, with its row count, or what's missing and "finish set-up".
// "Finish set-up" also shows when the datasets are all there but the change history isn't switched
// on (an install made before it existed). Shown on the Configure tab (configureTab.jsx).
// `reloadKey`: change it to re-count, as Configure does after a Save.
export function QaPatternSettings({ value, onChange, apiLoad, reloadKey }) {
  const { app, type, siteType } = useContext(AdminContext);
  const { theme, UI } = useContext(ThemeContext);
  const { Icon } = UI;
  const t = { ...(theme?.admin?.settingsEditor || {}), ...qaConfigureTheme, ...(theme?.admin?.qaConfigure || {}) }
  const { falcor } = useFalcor();
  const { revalidate } = useRevalidator();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [datasetsUrl, setDatasetsUrl] = useState(null);
  const [found, setFound] = useState(null); // { [key]: sourceId | null } for the unlinked ones
  const [counts, setCounts] = useState({}); // { [key]: rows } for the linked ones
  const [historyEdits, setHistoryEdits] = useState(null); // writes still needed to switch history on
  const [finished, setFinished] = useState(0); // bumped after finish set-up, to re-check

  const refs = value?.qa?.datasets || {};
  const unlinked = QA_DATASETS.filter(d => !refs[d.key]);
  const linked = QA_DATASETS.length - unlinked.length;
  const leftOver = found ? unlinked.filter(d => found[d.key]).length : 0;
  const missing = found ? unlinked.length - leftOver : unlinked.length;
  const instance = getInstance(value?.type);

  useEffect(() => {
    if (!unlinked.length) return setFound({});
    getSourceIdsBySlug(falcor, app, unlinked.map(d => qaDatasetSlug(instance, d.key)))
      .then(ids => setFound(Object.fromEntries(unlinked.map(d => [d.key, ids[qaDatasetSlug(instance, d.key)]]))));
  }, [linked]);

  useEffect(() => {
    let current = true;
    Promise.all(QA_DATASETS.filter(d => refs[d.key]).map(async d => {
      const ref = refs[d.key];
      const length = await apiLoad({
        format: { app, type: `${ref.slug}|${ref.view_id}:data`, env: `${app}+${ref.slug}`, view_id: ref.view_id },
        children: [{ type: () => {}, action: 'udaLength', path: '/', filter: { options: '{}' } }],
      }, '/').catch(() => null);
      return [d.key, length == null ? null : +(length?.value ?? length) || 0];
    }))
      .then(pairs => current && setCounts(Object.fromEntries(pairs)));
    return () => { current = false; };
  }, [linked, reloadKey]);

  useEffect(() => {
    if (unlinked.length) return setHistoryEdits(null);
    let current = true;
    loadQaChangeHistoryPlan({ falcor, app, datasets: refs })
      .then(edits => current && setHistoryEdits(edits.length))
      .catch(() => current && setHistoryEdits(null));
    return () => { current = false; };
  }, [linked, reloadKey, finished]);

  useEffect(() => {
    if (!value?.dmsEnvId) return;
    loadSitePatterns(apiLoad, app, siteType).then(patterns => {
      const datasets = patterns.find(p => p?.pattern_type === 'datasets' && +p.dmsEnvId === +value.dmsEnvId);
      setDatasetsUrl(datasets ? `/${`${datasets.base_url || ''}`.replace(/^\/+|\/+$/g, '')}` : null);
    });
  }, [value?.dmsEnvId]);

  const createMissing = async () => {
    setBusy(true);
    setError('');
    try {
      const site = await loadSiteData(apiLoad, app, siteType);
      const result = await installQa({
        falcor, app, siteId: site?.id, siteInstance: getInstance(siteType) || type,
        patternId: value.id, instance, installName: value.name,
        patterns: await loadSitePatterns(apiLoad, app, siteType),
      });
      // The tab's Save sends this whole draft, so it takes the install's writes too.
      // Only `qa`'s version and datasets: the draft's other `qa` settings (its switches) stay.
      onChange(draft => {
        draft.dmsEnvId = result.env.id;
        if (!draft.qa) draft.qa = {};
        draft.qa.version = 1;
        draft.qa.datasets = result.datasets;
        if (result.authPermissions) draft.authPermissions = result.authPermissions;
      });
      setFinished(n => n + 1);
      revalidate();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  // What "finish set-up" will do, in one sentence.
  const finishing = [missing && `creates the ${missing} missing`, leftOver && `links the ${leftOver} left by an interrupted set-up`].filter(Boolean).join(' and ');
  const finishNote = !found ? 'checking…'
    : linked ? `Set-up stopped part way. Finishing it ${finishing} and keeps the rest.`
    : `Not set up yet. Finishing set-up ${finishing}.`;
  const historyOff = !unlinked.length && historyEdits > 0;

  return (
    <div className={`${t.card} ${t.datasetsCard}`}>
      <div className={t.cardHeader}>
        <span className={t.cardHeaderLabel}>datasets</span>
        <span className={t.spacer} />
        {unlinked.length
          ? <span className={t.badgeWarn}>{unlinked.length} missing</span>
          : <span className={t.badgeOk}>all linked</span>}
      </div>
      <ul className={t.datasetList}>
        {QA_DATASETS.map(d => {
          const ref = refs[d.key];
          const n = counts[d.key];
          return (
            <li key={d.key} className={t.datasetRow}>
              {ref ? <Icon icon='CircleCheck' className={t.datasetTick} /> : <span className={t.datasetRing} aria-hidden />}
              <span className={t.datasetName}>{d.name}</span>
              <span className={t.datasetSlug}>{ref?.slug || qaDatasetSlug(instance, d.key)}</span>
              {ref
                ? <span className={t.datasetCount}>{n == null ? '…' : `${n} row${n === 1 ? '' : 's'}`}</span>
                : <span className={t.datasetMissing}>{found?.[d.key] ? 'not linked' : 'missing'}</span>}
            </li>
          );
        })}
      </ul>
      {(unlinked.length > 0 || historyOff || datasetsUrl || error) && (
        <div className={t.cardFooter}>
          {unlinked.length > 0 || historyOff ? (
            <>
              <span className={t.datasetNote}>
                {unlinked.length > 0 ? finishNote : 'Change history isn’t switched on. Finishing set-up switches it on and keeps the rest.'}
              </span>
              <button type={'button'} className={t.btnSave} disabled={busy || !found} onClick={createMissing}>
                {busy ? 'finishing…' : 'finish set-up'}
              </button>
            </>
          ) : datasetsUrl && (
            <Link to={datasetsUrl} className={t.datasetLink}>browse in Datasets<Icon icon='ArrowRight' className={t.datasetLinkIcon} /></Link>
          )}
          {error && <span className={t.qaError}>{error}</span>}
        </div>
      )}
    </div>
  );
}
