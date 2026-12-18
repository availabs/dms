import { OnAirClaimEdit, OnAirClaimView } from './OnAirClaim';

// Registry entry for the WCDB OnAirClaim section, shipped by the THEME via `theme.pageComponents` like
// ShowBlockNav. Place it on the admin playlist page (station_admin), never a public page: claiming the air is
// for signed-in DJs (owner, 2026-12-14).
//
// WHY A SECTION. It isn't a view of rows: it reads and writes the plugin's claim routes (onair/claims.js) and
// polls them. Authors place it and set its labels; the rules (who may claim, how long a claim lasts) live on the
// server.
export default {
  name: 'On Air Claim',
  type: 'onAirClaim',
  useDataSource: false,
  useDataWrapper: false,
  themeKey: 'onAirClaim',

  defaultState: {
    display: {
      tz: 'America/New_York',
      claimLabel: "I'm on air",
      confirmClaimLabel: "Confirm I'm on air",
      signOffLabel: 'Sign off',
      liveLabel: 'On air',
      idleLabel: 'No DJ on air',
      sinceLabel: 'Since',
      untilLabel: 'Until',
      icon: 'Microphone',
      youLabel: 'you',
    },
  },

  controls: {
    more: [
      { type: 'input', label: 'Station timezone', key: 'tz' },
      { type: 'input', label: 'Claim button', key: 'claimLabel' },
      { type: 'input', label: 'Confirm takeover button', key: 'confirmClaimLabel' },
      { type: 'input', label: 'Sign off button', key: 'signOffLabel' },
      { type: 'input', label: 'Live pill label', key: 'liveLabel' },
      { type: 'input', label: 'Nobody on air', key: 'idleLabel' },
      { type: 'input', label: 'Since label', key: 'sinceLabel' },
      { type: 'input', label: 'Until label', key: 'untilLabel' },
      { type: 'input', label: 'Icon', key: 'icon' },
    ],
  },

  EditComp: OnAirClaimEdit,
  ViewComp: OnAirClaimView,
};
