import React from 'react'
import { AuthContext } from '../context'
import { callAuthServer } from '../api'

// One of the all-sites reads (dms-server auth/handlers/access.js: holders of `all-sites` on this site).
// Returns { data, error, reload }; `data` is null until the first answer.
export function usePlatformRead(path, extra = {}, enabled = true) {
    const { user, AUTH_HOST } = React.useContext(AuthContext) || {}
    const [state, setState] = React.useState({ data: null, error: '' })
    const key = JSON.stringify(extra)
    const load = React.useCallback(async () => {
        if (!enabled || !user?.token) return
        const res = await callAuthServer(`${AUTH_HOST}${path}`, { token: user.token, ...JSON.parse(key) })
            .catch(() => ({ error: 'Cannot contact the authentication server.' }))
        setState(res.error ? { data: null, error: res.error } : { data: res, error: '' })
    }, [enabled, user?.token, AUTH_HOST, path, key])
    React.useEffect(() => { load() }, [load])
    return { ...state, reload: load }
}
