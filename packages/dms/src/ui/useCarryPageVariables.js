import React from "react";
import { useLocation } from "react-router";
import { MountContext } from "./mountContext";
import { carryPageVariables } from "../utils/nav";

/**
 * The href a link should use so the page variables its destination accepts follow the reader
 * (utils/nav.js carryPageVariables). Returns `(path, { link, atClick }) => href`.
 *   link:    this link opted in ("Keep page variables")
 *   atClick: read the address the browser shows now, for a click handler; a rendered href uses
 *            the router's location, which is also right on the server
 * With no page index on MountContext (another pattern, an older provider) the path comes back as is.
 */
export function useCarryPageVariables() {
    const { pageVariables, baseUrl } = React.useContext(MountContext) || {};
    const { search } = useLocation();
    return React.useCallback((path, { link = false, atClick = false } = {}) => {
        if (!pageVariables) return path;
        const current = atClick && typeof window !== 'undefined' ? window.location.search : search;
        return carryPageVariables(path, current, pageVariables, { link, baseUrl });
    }, [pageVariables, baseUrl, search]);
}
