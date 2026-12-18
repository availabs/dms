import React from 'react'
import { SymbologyContext } from '../../../..'
import { MapEditorContext } from "../../../../../context"
import { ThemeContext } from "~/dms/packages/dms/src"
import { useNavigate } from 'react-router'
import { get } from 'lodash-es'
import { symbologyControlTheme } from '../SymbologyControl.theme'


export function CreateSymbologyMenu({ button, className}) {
  const [showCreate, setShowCreate] = React.useState(false)

  return (
      <div 
        onClick={() => setShowCreate(true)}
        className={className}
      >
        <CreateSymbologyModal open={showCreate} setOpen={setShowCreate}/>
        {button}
      </div>
  )
}

const DEFAULT_CREATE_SYMBOLOGY_MODAL_STATE = {
  name: '',
  loading: false
};

function CreateSymbologyModal ({ open, setOpen })  {
  const cancelButtonRef = React.useRef(null)
  const { app, type, useFalcor, baseUrl } = React.useContext(MapEditorContext);
  const { falcor } = useFalcor();
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Modal, Button } = UI || {};
  const t = { ...symbologyControlTheme, ...(theme?.mapeditor?.symbologyControl || {}) };
  const { setState } = React.useContext(SymbologyContext)
  const navigate = useNavigate();
  const [modalState, setModalState] = React.useState(DEFAULT_CREATE_SYMBOLOGY_MODAL_STATE)

  const createSymbologyMap = React.useCallback(() => {

    const newSymbology = {
      name: modalState.name,
      description: 'map',
      symbology: {
        layers: {}
      }
    }

    falcor.call(
      ["dms", "data", "create"],
      [app, type, newSymbology]
    )
    .then(res => {
// console.log("SYMBOLOGY CREATE RESPONSE:", res)
      const dataIdPath = ["json", "dms", "data", "byId"];
      const dataById = get(res, dataIdPath, {});
      const [dataId] = Object.keys(dataById);
// console.log("DATA ID:", dataId);
      if (dataId) {
        const symbologyPath = [...dataIdPath, dataId, "data"];
        const symbology = get(res, symbologyPath);
        setOpen(false);
        setState(symbology);
        setModalState(DEFAULT_CREATE_SYMBOLOGY_MODAL_STATE);
        navigate(`${ baseUrl }/edit/${ dataId }`);
      }
    })
  }, [app, type, falcor, baseUrl, modalState.name, setOpen, setState, navigate]);
  
  return (
    <Modal
      open={open}
      setOpen={setOpen}
      initialFocus={cancelButtonRef}
    >
      <h3 className={t.createTitle}>New map</h3>
      <p className={t.createText}>Starts empty. The first layer you add sets the starting view.</p>
      <div className={t.createBody}>
        <label className={t.fieldLabel} htmlFor='mapeditor-new-map-name'>map name</label>
        <input
          id='mapeditor-new-map-name'
          value={modalState.name}
          onChange={e => setModalState({...modalState, name: e.target.value})}
          className={t.createInput} placeholder={'e.g. Flood exposure by municipality'}/>
      </div>
      <div className={t.dialogFooter}>
        <Button
          activeStyle='action'
          onClick={() => {
            setOpen(false);
            setModalState(DEFAULT_CREATE_SYMBOLOGY_MODAL_STATE);
          }}
          ref={cancelButtonRef}
        >
          cancel
        </Button>
        <Button
          activeStyle='primary'
          disabled={modalState.loading || modalState.name?.length < 4}
          onClick={createSymbologyMap}
        >
          {modalState.loading ? 'creating…' : 'create map'}
        </Button>
      </div>
    </Modal>
  )

}