import React from "react";
import { ThemeContext, getComponentTheme } from "../../../../../dms/packages/dms/src/ui/useTheme";
import useModalOverlay from "../../../../../dms/packages/dms/src/ui/components/useModalOverlay";
import { routecreationTheme } from "../routecreation.theme";

// "New route" or "Open a route…" with unsaved changes asks first (route-creation-start-new-route.md,
// decision B) — in-page, on the save modal's own backdrop/card chrome, never a browser `confirm()`.
// Only shown when comp.jsx's snapshot comparison says something changed since the last load or save.
export const NewRouteConfirmModal = ({
  open,
  routeName,
  onCancel,
  onConfirm,
  title = "Start a new route?",
  confirmLabel = "Discard and start new",
  consequence = "Starting a new route discards them.",
}) => {
  const { theme: themeFromContext = {} } = React.useContext(ThemeContext) || {};
  const t = { ...routecreationTheme, ...getComponentTheme(themeFromContext, "routecreation") };
  useModalOverlay(open, onCancel);

  if (!open) return null;

  return (
    <>
      <div className={t.saveModalBackdrop} onClick={onCancel} />
      <div className={t.saveModalWrapper}>
        <div className={t.saveModalCard}>
          <div className={t.saveModalBody}>
            <div className={t.saveModalTitle}>{title}</div>
            <p className={t.confirmModalText}>
              {routeName ? `Your changes to “${routeName}” haven't been saved.` : "This route hasn't been saved."}{" "}
              {consequence}
            </p>
            <div className={t.saveModalFoot}>
              <button type="button" className={t.saveModalCancelBtn} onClick={onCancel}>
                Keep editing
              </button>
              <button type="button" className={t.saveModalSubmitBtn} onClick={onConfirm}>
                {confirmLabel}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
