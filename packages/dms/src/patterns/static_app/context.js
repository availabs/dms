import React from 'react'

// What the static_app route's shell hands its view: the API host the content origin is asked of.
export const StaticAppContext = React.createContext({ API_HOST: '' })
