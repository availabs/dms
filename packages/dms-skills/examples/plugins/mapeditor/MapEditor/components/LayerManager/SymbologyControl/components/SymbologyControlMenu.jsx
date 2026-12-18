import React from 'react'
import { MapEditorContext } from "../../../../../context"
import { ThemeContext } from "~/dms/packages/dms/src"
import { useParams, useNavigate } from 'react-router'
import { LOCAL_STORAGE_KEY_BASE } from '../../../../'
import { symbologyControlTheme } from '../SymbologyControl.theme'

export function SymbologyControlMenu({ button, className }) {
  const [showSaveChanges, setShowSaveChanges] = React.useState(false)

  return (
      <div 
        onClick={() => setShowSaveChanges(true)}
        className={className}
      >
        <DeleteSymbologyModal open={showSaveChanges} setOpen={setShowSaveChanges}/>
        {button}
      </div>
  )
}

const DeleteSymbologyModal = ({open, setOpen}) => {
  const { app, type, useFalcor, baseUrl, params } = React.useContext(MapEditorContext);
  const { falcor } = useFalcor();
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Button, Modal, Icon } = UI;
  const t = { ...symbologyControlTheme, ...(theme?.mapeditor?.symbologyControl || {}) };
  const { id: symbologyId } = params;
  const navigate = useNavigate();

  const deleteSymbology = React.useCallback(e => {
    falcor.call(
        ["dms", "data", "delete"],
        [app, type, symbologyId]
      )
      .then(() => {
        const symbologyLocalStorageKey = LOCAL_STORAGE_KEY_BASE + `${ symbologyId }`;
        window.localStorage.removeItem(symbologyLocalStorageKey);
        navigate(baseUrl);
      });
  }, [app, type, symbologyId, navigate, baseUrl]);

  return (
    <Modal
      open={open}
      setOpen={setOpen}
    >
      <div className={t.deleteHeader}>
        <span className={t.deleteIconWrapper}><Icon icon='Trash' className={t.deleteIcon} /></span>
        <div>
          <h3 className={t.deleteTitle}>Delete this map?</h3>
          <p className={t.deleteMessage}>The map and its styling are deleted. Its layers&rsquo; datasets are not touched. This can&rsquo;t be undone.</p>
        </div>
      </div>
      <div className={t.dialogFooter}>
        <Button activeStyle='action' onClick={() => setOpen(false)}>cancel</Button>
        <Button activeStyle='dangerSolid' onClick={deleteSymbology}>delete map</Button>
      </div>
    </Modal>
  )
}