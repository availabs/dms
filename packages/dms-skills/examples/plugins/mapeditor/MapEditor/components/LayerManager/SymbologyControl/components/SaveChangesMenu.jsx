import React, { useContext, useState } from 'react'
import { SymbologyContext } from '../../../..'
import { ThemeContext } from "~/dms/packages/dms/src"
import { symbologyControlTheme } from '../SymbologyControl.theme'
import { useSymbologySave, generateDefaultName } from '../useSymbologySave'

// The bar's save control: "save" writes straight away; the chevron opens a menu with the unsaved state (only that
// there are changes — no list, owner decision 2), save, save as new, and discard (which asks once more).
export function SaveChangesMenu() {
  const { UI, theme } = useContext(ThemeContext) || {};
  const { Button, Popup, Icon } = UI || {};
  const t = { ...symbologyControlTheme, ...(theme?.mapeditor?.symbologyControl || {}) };
  const { state } = useContext(SymbologyContext);
  const { isModified, save, discard, saveAs } = useSymbologySave();
  const [saving, setSaving] = useState(false);
  const [newName, setNewName] = useState('');
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // a save that went through without a new thumbnail (the upload failed): shown until the next save
  const [thumbnailError, setThumbnailError] = useState(null);

  const doSave = () => {
    setSaving(true);
    Promise.resolve(save())
      .then(res => setThumbnailError(res?.thumbnailError || null))
      .finally(() => setSaving(false));
  };

  return (
    <span className={t.saveGroup}>
      {thumbnailError && (
        <span className={t.thumbnailWarning} title={`Saved without a new thumbnail: ${thumbnailError}`}>
          <Icon icon='Alert' className={t.thumbnailWarningIcon} />no thumbnail
        </span>
      )}
      <Button activeStyle='primaryXs' disabled={!isModified || saving} onClick={doSave} title={isModified ? 'Save changes' : 'No pending changes'}>
        {saving ? 'saving…' : 'save'}
      </Button>
      <Popup
        preferredPosition='bottom'
        onOpenChange={open => { if (open) { setNewName(generateDefaultName(state?.name || '')); setConfirmDiscard(false); } }}
        button={<Button activeStyle='primaryXs' title='Save options'><Icon icon='ChevronDown' className={t.saveChevron} /></Button>}
      >
        {({ setOpen }) => (
          <div className={t.saveMenu}>
            <div className={t.saveMenuHeader}>
              <span className={isModified ? t.saveMenuDotUnsaved : t.saveMenuDotClean} />
              <span className={t.saveMenuTitle}>{isModified ? 'You have unsaved changes' : 'No pending changes'}</span>
            </div>
            {thumbnailError && (
              <div className={t.saveMenuWarning}>Saved without a new thumbnail: {thumbnailError}. The map&rsquo;s changes are saved.</div>
            )}
            <div className={t.saveMenuBody}>
              <Button activeStyle='primaryBlock' disabled={!isModified || saving} onClick={() => { doSave(); setOpen(false); }}>
                Save changes
              </Button>
              <div className={t.saveAsRow}>
                <input className={t.saveAsInput} value={newName} placeholder='New map name' onChange={e => setNewName(e.target.value)} />
                <Button activeStyle='action' disabled={!newName} onClick={() => { saveAs(newName); setOpen(false); }}>
                  Save as new
                </Button>
              </div>
              {!confirmDiscard ? (
                <Button activeStyle='linkMetaDanger' disabled={!isModified} onClick={() => setConfirmDiscard(true)}>
                  Discard changes
                </Button>
              ) : (
                <div className={t.discardConfirm}>
                  Discard every unsaved change?
                  <Button activeStyle='smallDanger' onClick={() => { discard(); setOpen(false); }}>discard</Button>
                  <Button activeStyle='small' onClick={() => setConfirmDiscard(false)}>keep</Button>
                </div>
              )}
            </div>
          </div>
        )}
      </Popup>
    </span>
  );
}
