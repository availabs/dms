# Theme, step 5: the key reference for every primitive

From `components.html` and `patterns.html`. For each `data-primitive` section there, write the key of the same
name. **Shape** says whether the key has named styles (`styles`: `{ "options": {...}, "styles": [...] }`) or
sits flat (`flat`: `{ "key": "classes" }`). The keys listed are the ones the component reads; give every one the
design shows. Navigation is [navigation.md](./navigation.md); layout and grid [layout.md](./layout.md); text
[text.md](./text.md).

Keys ending in `Style` (`closeButtonStyle`, `buttonStyle`, `mobileButtonStyle`) hold the **name of a `button`
style**, not classes. Keys ending in `Icon` or `IconName` that the library sets to a word (`XMark`, `Check`) hold an
**icon name**.

## `button` (styles)

One key per style: `button`, the full class string. The look is chosen by style **name**, all over the site:

| Style | Used for |
|---|---|
| `styles[0]` (named `default Buttons` in the library) | the primary action, and every button that names no style |
| `plain` | quiet secondary buttons |
| `active` | a pressed or selected button |
| `primary`, `action`, `danger`, `dangerSolid`, `small`, `smallDanger` | the named roles pages and editors ask for |
| `chip`, `chipOn`, `segment`, `segmentOn` | chip toggles and segmented controls |
| `modalCancel`, `modalDelete` | the delete confirmation's buttons |
| `drawerClose`, `lexModalClose` | close buttons on drawers and editor dialogs |
| `navMobile`, `themeToggle`, `menuTrigger` | nav menu button, theme toggle, "⋯" menu button |
| `linkProse`, `linkMeta` | buttons that look like links |

Restyle at least `styles[0]`, `plain`, `active`, `primary`, `action`, `danger`, and the six chrome styles
(`modalCancel`, `modalDelete`, `drawerClose`, `navMobile`, `themeToggle`, `menuTrigger`). The library has many
more for editor tools; those you leave keep the library look inside the editor only. Rich text's Button dialog
lists your style names for authors.

## Forms

| Key | Shape | Keys |
|---|---|---|
| `input` | styles | `input` (the field: border, fill, height, text, focus ring, placeholder), `inputContainer`, `textarea`, `confirmButtonContainer`, `editButton`, `cancelButton`, `confirmButton` (inline edit icons) |
| `textarea` | styles | `textAreaContainer`, `textarea`, `confirmButtonContainer`, `editButton`, `cancelButton`, `confirmButton` |
| `multiselect` | styles | `mainWrapper`, `inputWrapper` (the closed control), `caretWrapper`, `caretIcon`, `singleValue`, `singlePlaceholder`, `singleClearWrapper`, `tokenWrapper` (a chosen value as a chip), `removeIcon`, `removeIconName`, `removeIconClass`, `input` (the search box), `menuWrapper` (the open menu), `alwaysOpenMenuWrapper`, `tabularMenuWrapper`, `optionsWrapper`, `groupHeading`, `menuItem` (an option, with hover), `selectedValueIconName`, `selectedValueIcon`, `smartMenuWrapper`, `smartMenuItem`, `statusWrapper`, `error`, `disabled`, `view` |
| `buttonSelect` | styles | `wrapper`, `buttonStyle`, `buttonActiveStyle` (button style names) |
| `switch` | styles | `trackOn`, `trackOff`, `knob`, `disabled`, `focus` |
| `tabs` | styles | `tabGroup`, `tablist`, `tab` (the chosen tab has `aria-selected="true"`: style it with `aria-selected:` variants), `tabpanels`, `tabpanel`, `tabTitle` |
| `field` | flat | `field` (the row), `labelRow`, `labelStyle` (a `fieldLabel` style name), `description` (help text) |
| `fieldLabel` | styles | `text`, `wrapper`. Named styles in use: `inline`, `row`, `fieldSetLabel` |
| `label` | flat | `labelWrapper`, `label` |
| `fileInput` | styles | `wrapper`, `buttonStyle`, `fileName`, `fileNameEmpty`, `dropzone`, `dropzoneDragging`, `dropzoneTitle`, `dropzoneHint` |

The `multiselect` style named in a filter design (see `filters`) changes the select's look inside filters.

## Overlays

| Key | Shape | Keys |
|---|---|---|
| `dialog` | flat | `dialogContainer`, `backdrop`, `dialogContainer2`, `dialogPanel` (the panel: fill, border, radius, shadow, padding), `sizes` (an object: `xs` .. `5xl`, each a max-width class) |
| `dialogActions` | flat | `wrapper` (the row of buttons at a dialog's foot) |
| `modal` | styles | `panel`, `backdrop`, `overlay`, `scroller`, `positioner`; and for editor dialogs `header`, `title`, `body`, `closeButtonStyle` |
| `drawer` | flat | `panel`, `closeButtonStyle` |
| `deleteModal` | styles | `content`, `iconWrap`, `icon`, `iconClass`, `textWrap`, `title`, `body`, `actions`, `cancelButtonStyle`, `deleteButtonStyle`, `list`, `listItem`, `note`, `error` |

## Containers and atoms

| Key | Shape | Keys |
|---|---|---|
| `pill` | styles | `wrapper`. One style per color: restyle `default`, `gray`, `blue`, `green`, `orange`, `red`, `status_good`, `status_warn`, `status_bad`, `status_na`, `count`, `tag` |
| `icon` | flat | `iconWrapper`, `icon` (default size and stroke color) |
| `attribution` | flat | `wrapper`, `label`, `link`, `divider` |
| `themeToggle` | flat | `buttonStyle`, `icon` |

### `dataCard` (styles): the Card section

The Card shows a dataset's rows as cards (compact view) or as a column of fields (simple view). Its main keys:

| Keys | What they style |
|---|---|
| `mainWrapperCompactView`, `mainWrapperSimpleView` | the whole Card: the grid of cards, or the list |
| `subWrapper`, `subWrapperCompactView`, `subWrapperSimpleView` | one card. No radius or fill on `subWrapperCompactView` for a one-card section: the section's box draws it |
| `cardBorder`, `itemBorder` | the border around each card in a grid of several |
| `headerValueWrapper`, `headerValueWrapperCompactView`, `headerValueWrapperSimpleView`, `headerValueWrapperFullBleed` | one cell: label and value together |
| `header`, `value`, `valueWrapper`, `description` | a cell's label, its value, the value's box, a description line |
| `cellBorderSides` | an object `{ top, right, bottom, left }` of border classes for cell dividers. Set it with the brand's line; with rounded cells add `rounded-none!` |
| `itemFlexCol`, `itemFlexRow`, `itemFlexColReverse`, `itemFlexRowReverse` | label above, beside, below the value |
| `justifyTextLeft`, `justifyTextRight`, `justifyTextCenter` | text alignment options |
| `linkColValue` | a link cell's value (default is blue and underlined: restyle it) |
| `iconAndColorValues` | a cell with an icon or a colored value |
| `imgXS` .. `img8XL`, `imgDefault` | image cell sizes |
| `imgEditEmpty`, `imgEditFilled`, `imgEditHint`, `imgEditError` | the image picker while editing |
| `formEditButtonsWrapper`, `formAddNewItemWrapper`, `reorder*` | editing a card's data |

An author picks a cell's type style from `textSettings` ([text.md](./text.md)), so the Card's text sizes come from
there; `header` and `value` are the defaults.

### `table` (styles): the Spreadsheet

| Keys | What they style |
|---|---|
| `tableContainer`, `tableContainerNoPagination` | the scroll box |
| `headerContainer`, `headerWrapper`, `headerCellContainer`, `headerCellContainerBg`, `headerCellContainerBgSelected`, `stickyHeader` | the header row and its cells |
| `headerCellBtn`, `headerCellBtnActive`, `headerCellLabel` | a header cell's menu button (sorted: active) |
| `cell`, `cellInner`, `cellBg`, `cellBgOdd`, `cellBgEven`, `cellBgSelected`, `stripedRow`, `cellFrozenCol`, `cellInvalid`, `totalRow`, `totalCell` | body cells and rows |
| `emptyRow` | the "no rows" line |
| `paginationContainer`, `paginationInfoContainer`, `paginationPagesInfo`, `paginationRowsInfo`, `paginationControlsContainer`, `pageRangeItem`, `pageRangeItemActive`, `pageRangeItemInactive` | the pagination bar; the current page |
| `actionsMenu`, `actionsMenuItem`, `actionsMenuTriggerStyle`, `actionDeleteBtnStyle` | the row actions menu |
| `openOut*` | the panel that opens a row in full |

## Menus, charts, maps, filters

| Key | Shape | Keys |
|---|---|---|
| `navigableMenu` | styles | `buttonStyle` (a button style name), `icon` (icon name), `menuWrapper`, `menuHeaderWrapper`, `menuTitle`, `menuItemsWrapper`, `menuItem`, `menuItemHover`, `menuItemIconWrapper`, `menuItemLabel`, `subMenuIcon`, `subMenuIconWrapper`, `valueWrapper`, `separator`, `breadcrumbWrapper`, `breadcrumbItem`, `breadcrumbItemActive` |
| `avlGraph` | styles | `bgColor`, `textColor`, `padding`, `text`, `headerWrapper`, `scaleWrapper`, `scaleItem`, and `chartDefaults.colors`: `{ "type": "palette", "value": ["#1f4e79", "#f2b134", ...] }`, the series colors in order |
| `map` | styles | icon names (`zoomInIcon`, `zoomOutIcon`, `homeIcon`, `closeIcon`, ...), and objects `legend` (`panel`, `header`, `headerTitle`, `row`, `label`, ...), `popup` (`panel`, `infoPanel`, `listItem`, ...), `hover` (`panel`, ...) |
| `filters` | flat | `filtersWrapper`, `filterLabel`, `labelWrapperStacked`, `labelWrapperInline`, `conditionRowStacked`, `conditionRowInline`, `filterSettingsWrapperStacked`, `filterSettingsWrapperInline`, `conditionsGrid`, `input`, `settingPillsWrapper`, `settingPill`, `settingLabelStyle`, `activeTokensWrapper`, `activeToken`, `activeTokenRemove`, `clearAll`, `toggleButton`, `toggleIcon`, `loadingText`; also `placement` (`stacked` or `inline`) |

`filters` may also be given as named styles (`options` and `styles`); the Filter section then lets authors pick a
whole filter design by name, and each style may name a `controlStyle`: the `multiselect` style its select uses.

## A key this page doesn't list

Leave it. The library has more keys (editor panels, admin pages, column types); they draw the editing tools.
If a live page shows a default-looking part that is not here, tell the user what it is rather than guessing a key.

Next: [text.md](./text.md).
