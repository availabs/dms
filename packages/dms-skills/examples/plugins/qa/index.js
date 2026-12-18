import siteConfig from './siteConfig'
import defaultTheme from './defaultTheme'
import { qaBeforeCreate, qaAfterCreate } from './install'
import { trackOnPublish } from './publish'
import { lazyComponent } from '~/dms/packages/dms/src'
import qaFormat from './qa.format'

// The install's Configure tab, loaded with the Pattern Editor tab that shows it.
const QaConfigureTab = lazyComponent('qa/ConfigureTab', () => import('./admin/configureTab').then(m => ({ default: m.QaConfigureTab })))

// The `qa` pattern type ("Tickets"): ticketing, delivery QA and help desk. Each qa pattern row is its own
// install, with its own datasets. Registered with registerPatternTypes (patterns/registry.js).
export default {
  siteConfig,
  label: 'Tickets',
  description: 'Tickets, delivery QA and help desk',
  admin: {
    // registering the type is what offers it in Add Pattern and the Type select; no env flag
    addable: true,
    order: 50,
    defaultName: 'QA',
    // a copy would take a fixed field list and drop the install's own settings and dataset refs
    duplicable: false,
    beforeCreate: qaBeforeCreate,
    afterCreate: qaAfterCreate,
    editorTabs: [{ name: 'Configure', path: 'configure', icon: 'Settings', component: QaConfigureTab }],
  },
  // adds a just-published page to the installs that cover its pattern (publish.js)
  onPagePublish: trackOnPublish,
  // the pages' look, the Report an issue widget's (`theme.qa`); withQaTheme.js applies it on QA pages
  defaultTheme,
  formats: [qaFormat],
}
