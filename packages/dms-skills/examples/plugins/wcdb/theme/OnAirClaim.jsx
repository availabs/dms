import React from "react"
import { ThemeContext, getComponentTheme, ComponentContext } from "../lib"
import { useMusicApi } from "../music/client/api"
import { onAirClaimTheme } from "./OnAirClaim.theme"

// WCDB OnAirClaim — "I'm on air" / "Sign off" for the admin playlist (Phase 4 of
// planning/wcdb/tasks/current/on-air-logging-and-rotation.md).
//
// A signed-in DJ claims the air, and songs logged while the claim is open are credited to them. The claim runs
// until the next scheduled show starts (at most 4 hours) or until they sign off. The server takes the DJ from the
// session (onair/claims.js), so this component never sends a user: it can only ever claim as whoever is signed in.
//
// Not bound to a dataset: it reads and writes the plugin's /onair routes, and polls every 30 s so a claim made on
// another screen, or one that ran out, shows up. Copy is the tool register (station_admin, voice/README.md);
// the labels are authorable.

const fmtTime = (iso, tz) => new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone: tz })
  .replace(/\s?(AM|PM)$/i, (_, p) => ` ${p.toLowerCase()}`)

export const OnAirClaimView = () => {
  const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
  const t = { ...onAirClaimTheme, ...getComponentTheme(themeFromContext, "onAirClaim") }
  const { state = {} } = React.useContext(ComponentContext) || {}
  const d = state.display || {}
  const tz = d.tz || "America/New_York"
  const api = useMusicApi()
  const [status, setStatus] = React.useState(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState(null)
  const [confirming, setConfirming] = React.useState(false)
  const signedIn = Boolean(api.user?.id)

  const load = React.useCallback(() => {
    if (!signedIn) return
    api.get("onair/status").then(s => { setStatus(s); setError(null) }).catch(e => setError(e.message))
  }, [api, signedIn])
  React.useEffect(() => {
    load()
    const id = setInterval(load, 30_000)
    return () => clearInterval(id)
  }, [load])

  const act = (path) => {
    setBusy(true); setError(null)
    api.post(path).then(s => { setStatus(s); setConfirming(false) })
      .catch(e => setError(e.message)).finally(() => setBusy(false))
  }

  if (!signedIn) return null
  if (!status) return <div className={t.wrapper}><span className={t.idle}>{error || "Loading…"}</span></div>

  const { claim, me } = status
  const mine = me?.on_air
  const Icon = UI?.Icon

  let action = null
  if (mine) {
    action = <button type="button" className={busy ? t.buttonBusy : t.button} disabled={busy} onClick={() => act("onair/sign-off")}>
      {d.signOffLabel || "Sign off"}
    </button>
  } else if (me?.can_claim && claim && !confirming) {
    // someone else is on air: taking over ends their claim, so it takes a second click
    action = <button type="button" className={t.button} onClick={() => setConfirming(true)}>{d.claimLabel || "I'm on air"}</button>
  } else if (me?.can_claim && claim && confirming) {
    action = <>
      <button type="button" className={t.cancel} onClick={() => setConfirming(false)} disabled={busy}>Cancel</button>
      <button type="button" className={busy ? t.buttonBusy : t.button} disabled={busy} onClick={() => act("onair/claim")}>
        {d.confirmClaimLabel || "Confirm I'm on air"}
      </button>
    </>
  } else if (me?.can_claim) {
    action = <button type="button" className={busy ? t.buttonBusy : t.button} disabled={busy} onClick={() => act("onair/claim")}>
      {d.claimLabel || "I'm on air"}
    </button>
  }

  return (
    <div className={t.wrapper}>
      <div className={t.lead}>
        <span className={claim ? t.discLive : t.disc}>
          {Icon ? <Icon icon={d.icon || "Microphone"} className={t.discIcon} /> : null}
        </span>
        <div className={t.body}>
          <div className={t.statusRow}>
            {claim
              ? <>
                  <span className={t.livePill}><span className={t.liveDot} />{d.liveLabel || "On air"}</span>
                  <span className={t.times}>{`${d.sinceLabel || "Since"} ${fmtTime(claim.started_at, tz)} · ${d.untilLabel || "Until"} ${fmtTime(claim.ends_at, tz)}`}</span>
                </>
              : <span className={t.idle}>{d.idleLabel || "No DJ on air"}</span>}
          </div>
          {claim && <div className={t.name}>{claim.on_air_name}{mine ? <span className={t.you}>{` (${d.youLabel || "you"})`}</span> : null}</div>}
          {confirming && claim && <div className={t.note}>{`Ends ${claim.on_air_name}'s claim`}</div>}
          {error && <div className={t.error}>{error}</div>}
        </div>
      </div>
      {action && <div className={t.actions}>{action}</div>}
    </div>
  )
}

export const OnAirClaimEdit = OnAirClaimView
