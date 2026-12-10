import React from 'react'

// What the Access shell loads once and every page under it reads (AccessShell.jsx): the people and
// groups of this site, the access summary and its containers, and where the pages are.
export const AccessContext = React.createContext(null)
export const useAccess = () => React.useContext(AccessContext) || {}
