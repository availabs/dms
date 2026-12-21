import React, {useEffect} from "react";
import { useNavigate, useLocation } from "react-router";
import { AuthContext } from "../context";
import { syncSessionCookie } from "../api";
import { dropPushOnSignOut } from "../../../utils/webPush";

export default function AuthLogout () {
    const {defaultRedirectUrl, setUser, AuthAPI} = React.useContext(AuthContext);
    const navigate = useNavigate();
    const location = useLocation();

    useEffect(() => {
        // this device stops getting push notifications for the person signing out (utils/webPush.js)
        if (AuthAPI) dropPushOnSignOut(AuthAPI);
        if (window.localStorage) {
            window.localStorage.removeItem('userToken');
        }
        syncSessionCookie(null);
        // the page's analytics session was linked to this user (E5): the next pageviews start a new one
        window.dmsAnalytics?.reset?.();
        setUser({authed: false})
        navigate(location?.state?.from || defaultRedirectUrl);
    }, []);

    return (
        <div>
            Logging out...
        </div>
    )
}
