import React, { useState } from 'react'
import { useNavigate } from 'react-router'
import { MapEditorContext } from "../../../../context"
import { ThemeContext } from "~/dms/packages/dms/src"

import { SymbologiesList } from './SymbologiesList';
import { INITIAL_NEW_MAP_MODAL_STATE } from '../SymbologyControl';
import { symbologySelectorTheme } from './SymbologySelector.theme';

export const SelectSymbology = ({ modalState, setModalState }) => {
  const { baseUrl, falcor, app, type } = React.useContext(MapEditorContext);
  const { UI, theme } = React.useContext(ThemeContext) || {};
  const { Button, Modal, Icon } = UI;
  const t = { ...symbologySelectorTheme, ...(theme?.mapeditor?.symbologySelector || {}) };
  const navigate = useNavigate();

  const deleteSymbology = React.useCallback(e => {
    falcor.call(
        ["dms", "data", "delete"],
        [app, type, modalState.symbologyId]
      )
      .then(() => {
        setModalState(INITIAL_NEW_MAP_MODAL_STATE)
      });
  }, [falcor, app, type, modalState.symbologyId, setModalState])

  return (
    <div>
      <Modal
        open={modalState.open}
        setOpen={() => setModalState({ ...modalState, open: !modalState.open })}
        activeStyle="wide"
      >
        <div className={t.modalHeader}>
          <h3 className={t.modalTitle}>
            Open a map
          </h3>
          <Button
            activeStyle={t.modalCloseStyle}
            title="Close"
            aria-label="Close"
            onClick={() => setModalState(INITIAL_NEW_MAP_MODAL_STATE)}
          >
            <Icon icon={t.modalCloseIcon} className={t.modalCloseIconClass} />
          </Button>
        </div>
        <div className={t.listWrapper}>
          <SymbologiesList
            selectedSymbologyId={modalState.symbologyId}
            setSelectedSymbologyId= {
              (newValue) => {
                setModalState({ ...modalState, symbologyId: newValue })
              }
            }
            />
        </div>
        <div className={t.footer}>
          <Button
            activeStyle={t.deleteButtonStyle}
            disabled={!modalState.symbologyId}
            onClick={ deleteSymbology }
          >
            delete
          </Button>
          <span className={t.footerSpacer} />
          <Button
            activeStyle={t.cancelButtonStyle}
            onClick={() => setModalState(INITIAL_NEW_MAP_MODAL_STATE)}
          >
            cancel
          </Button>
          <Button
            activeStyle={t.openButtonStyle}
            disabled={!modalState.symbologyId}
            onClick={() => {
              navigate(`${baseUrl}/edit/${modalState.symbologyId}`)
              setModalState(INITIAL_NEW_MAP_MODAL_STATE)
            }}
          >
            open map
          </Button>
        </div>
      </Modal>
    </div>
  );
};
