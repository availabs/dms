import React from 'react'
import { TreeNodeView } from './treeNode'
import { PublishStateView } from './publishState'
import { SectionsChipView } from './sectionsChip'
import { LastPublishedView } from './last_published'
import { ActivityActionBadgeView } from './activity_action_badge'
import { TextEdit, TextView } from './text'
import { DateEdit, DateView } from './date'
import { TextareaEdit, TextareaView } from './textarea'
import { BooleanEdit, BooleanView } from './boolean'
import { DmsFormatEdit, DmsFormatView } from './dms-format'
import { lazyComponent } from '../../utils/lazyComponent'
// Rich text is code-split: the editor (Lexical, its nodes, collab) is most of the UI kit's weight, and the
// shared chrome reaches this map (the user menu's NavigableMenu) on pages that show no rich text cell. The
// page pattern's rich-text section imports the editor itself, so a page with rich text has the chunk
// already and these resolve at once; SSR preloads them (utils/lazyComponent.js).
const LexicalEdit = lazyComponent('columnTypes/LexicalEdit', () => import('../components/lexical').then(m => ({ default: m.LexicalEdit })))
const LexicalView = lazyComponent('columnTypes/LexicalView', () => import('../components/lexical').then(m => ({ default: m.LexicalView })))
import { MultiSelectEdit as MultiselectEdit, MultiSelectView as MultiselectView } from '../components/MultiSelect'
import { RadioEdit, RadioView } from './radio'
import { CheckboxEdit, CheckboxView } from './checkbox'
import { ImageEdit, ImageView } from './image'
import { StatusPillEdit, StatusPillView } from './statusPill'
import { PriorityTierEdit, PriorityTierView } from './priorityTier'
import { DeltaEdit, DeltaView } from './delta'
import { TargetBarEdit, TargetBarView } from './targetBar'
import { DataBarEdit, DataBarView } from './dataBar'
import { DataColorCellEdit, DataColorCellView } from './dataColorCell'
import { VerdictDotEdit, VerdictDotView } from './verdictDot'
import { StatValueEdit, StatValueView } from './statValue'
import { CodeWithSubEdit, CodeWithSubView } from './codeWithSub'
import { DownloadButtonEdit, DownloadButtonView } from './downloadButton'
import { DesignFrameEdit, DesignFrameView } from './design_frame'
import { StageProgressEdit, StageProgressView } from './stage_progress'
import { FlowStepEdit, FlowStepView } from './flow_step'
import { StackedBarEdit, StackedBarView } from './stacked_bar'
import { KvChipsEdit, KvChipsView } from './kv_chips'
import { CommentThreadEdit, CommentThreadView } from './comment_thread'
import { LookupEdit, LookupView } from './lookup'
import Switch from '../components/Switch'

const text = { EditComp: TextEdit, ViewComp: TextView }
const date = { EditComp: DateEdit, ViewComp: DateView }
const textarea = { EditComp: TextareaEdit, ViewComp: TextareaView }
const boolean = { EditComp: BooleanEdit, ViewComp: BooleanView }
const dmsFormat = { EditComp: DmsFormatEdit, ViewComp: DmsFormatView }
const multiselect = { EditComp: MultiselectEdit, ViewComp: MultiselectView }
const radio = { EditComp: RadioEdit, ViewComp: RadioView }
const checkbox = { EditComp: CheckboxEdit, ViewComp: CheckboxView }
const lexical = { EditComp: LexicalEdit, ViewComp: LexicalView }
const image = { EditComp: ImageEdit, ViewComp: ImageView }
const statusPill = { EditComp: StatusPillEdit, ViewComp: StatusPillView }
const priorityTier = { EditComp: PriorityTierEdit, ViewComp: PriorityTierView }
const delta = { EditComp: DeltaEdit, ViewComp: DeltaView }
const targetBar = { EditComp: TargetBarEdit, ViewComp: TargetBarView }
const dataBar = { EditComp: DataBarEdit, ViewComp: DataBarView }
const dataColorCell = { EditComp: DataColorCellEdit, ViewComp: DataColorCellView }
const verdictDot = { EditComp: VerdictDotEdit, ViewComp: VerdictDotView }
const statValue = { EditComp: StatValueEdit, ViewComp: StatValueView }
const codeWithSub = { EditComp: CodeWithSubEdit, ViewComp: CodeWithSubView }
const downloadButton = { EditComp: DownloadButtonEdit, ViewComp: DownloadButtonView }
const designFrame = { EditComp: DesignFrameEdit, ViewComp: DesignFrameView }
const stageProgress = { EditComp: StageProgressEdit, ViewComp: StageProgressView }
const flowStep = { EditComp: FlowStepEdit, ViewComp: FlowStepView }
const stackedBar = { EditComp: StackedBarEdit, ViewComp: StackedBarView }
const kvChips = { EditComp: KvChipsEdit, ViewComp: KvChipsView }
const commentThread = { EditComp: CommentThreadEdit, ViewComp: CommentThreadView }
// fillsRow: Card hands it onChangeRow(patch) (and addItem in an add form): a pick fills sibling columns
const lookup = { EditComp: LookupEdit, ViewComp: LookupView, fillsRow: true }

// console.log('in column types', Lexical)
// columnTypes is a mutable registry: themes can extend it via theme.columnTypes
// (auto-registered in patterns/page/siteConfig.jsx) using registerColumnType.
// We mutate this object in place so existing consumers that hold a reference
// (e.g. UI.ColumnTypes via ui/index.js) immediately see new entries.
// A Card hands a cell its value as text, so a boolean column arrives as "true" / "false": a boolean `trueValue`
// matches either form (a switch on a DAMA boolean column showed off while the row said true).
const sameSwitchValue = (v, t) => v === t || (typeof t === 'boolean' && String(v) === String(t));
const switchIsOn = (value, trueValue) => trueValue === false ? !sameSwitchValue(value, true) : sameSwitchValue(value, trueValue);

const columnTypes = {
	'text': text,
  // 'string' is a selectable type in MetadataComp/RenderField's fieldTypes dropdown
  // (labeled "string (text)") but was never registered here — columns typed 'string'
  // (common for external/DAMA columns) silently fell back to the static DefaultComp
  // in Card/Table, rendering no edit control at all regardless of allowEditInView.
  'string': text,
  'textarea': textarea,
  'lexical': lexical,
  'number': {
      EditComp: (props) => <TextEdit {...props} type={'number'} />,
      ViewComp: (props) => <TextView {...props} type={'number'} />,
  },
  'date': date,
  'timestamp': {
      EditComp: (props) => <TextEdit {...props} type={'datetime-local'} />,
      ViewComp: (props) => <TextView {...props} type={'datetime-local'} />,
  },
	'boolean': boolean,
	'dms-format': dmsFormat,
	'select': {
      EditComp: (props) => <MultiselectEdit {...props} singleSelectOnly={true} />,
      ViewComp: (props) => <MultiselectView {...props} singleSelectOnly={true} />,
	},
	'multiselect': multiselect,
	'radio': radio,
  'checkbox': checkbox,
  'image': image,
  'status_pill': statusPill,
  'priority_tier': priorityTier,
  'delta': delta,
  'target_bar': targetBar,
  'data_bar': dataBar,
  'data_color_cell': dataColorCell,
  'verdict_dot': verdictDot,
  'stat_value': statValue,
  'code_with_sub': codeWithSub,
  'download_button': downloadButton,
  'design_frame': designFrame,
  'stage_progress': stageProgress,
  'flow_step': flowStep,
  'stacked_bar': stackedBar,
  'kv_chips': kvChips,
  'comment_thread': commentThread,
  // search as you type over an outside catalogue; the column's `lookup` setting describes it (lookup.utils.js)
  'lookup': lookup,
  'switch': {
        EditComp: ({trueValue=true, value, onChange, ...props}) => {
            const offValue = typeof trueValue === 'boolean' ? !trueValue : null;
            const isEnabled = switchIsOn(value, trueValue);
            return <Switch {...props} enabled={isEnabled}
                    setEnabled={e => onChange(e ? trueValue : offValue)}
                    size={'small'} />;
        },
        ViewComp: ({trueValue=true, onChange, value, allowEditInView, ...props}) => {
            const offValue = typeof trueValue === 'boolean' ? !trueValue : null;
            const isEnabled = switchIsOn(value, trueValue);
            return <Switch {...props} enabled={isEnabled}
                    disabled={!allowEditInView}
                    setEnabled={allowEditInView ? (e => onChange(e ? trueValue : offValue)) : undefined}
                    size={'small'} />;
        },
    },
  'tree_node': { ViewComp: TreeNodeView },
  'publish_state': { ViewComp: PublishStateView },
  'sections_chip': { ViewComp: SectionsChipView },
  'last_published': { ViewComp: LastPublishedView },
  'activity_action_badge': { ViewComp: ActivityActionBadgeView },
	'default': text
}

export function registerColumnType(name, def) {
    if (!name || !def) return;
    columnTypes[name] = def;
}

export function getColumnTypes() {
    return columnTypes;
}

//console.log('columnTypes', columnTypes)
export default columnTypes;
