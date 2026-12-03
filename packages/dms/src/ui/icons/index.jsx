import React from 'react'
import * as IconDefs from './icon_defs'

// IconSet mapping: maps exported icon names to source icon components
// Format: { icon: "SourceIconName", label: "ExportedName" }
// If label is omitted, the icon name is used as the export name
const iconList = [
  // Core/Required Icons
  { icon: "Default" },
  // tessera v6 glyphs (2026-10-07)
  { icon: "Table" },
  { icon: "Grid" },
  { icon: "ChevronRight" },
  { icon: "ChevronLeft" },
  // text formatting (a compact editor bar, 2026-11-17)
  { icon: "Bold" },
  { icon: "Italic" },
  { icon: "Underline" },
  { icon: "Strikethrough" },
  { icon: "ListBullet" },
  { icon: "ListNumbered" },
  { icon: "Quote" },
  { icon: "Code" },
  { icon: "CodeBlock" },
  { icon: "TextFormat" },
  { icon: "At" },
  { icon: "Trash" },
  { icon: "Users" },
  { icon: "X" },
  { icon: "Logout" },
  { icon: "Column" },
  { icon: "Row" },
  { icon: "Layers" },
  { icon: "ChevronDown" },
  { icon: "Globe" },
  { icon: "Publish" },
  { icon: "Text" },
  { icon: "Check" },
  { icon: "Ellipsis" },
  { icon: "Padding" },
  { icon: "Border" },
  { icon: "Toggle" },
  { icon: "Dot" },
  { icon: "Sliders" },
  { icon: "Map" },
  { icon: "File" },
  { icon: "Paperclip" },
  { icon: "TableColumns" },
  { icon: "Settings" },
  { icon: "Pages" },
  { icon: "Page" },
  { icon: "PageRound" },
  { icon: "History" },
  { icon: "SquarePlus", label: "InsertSection" },
  { icon: "MenuIcon", label: "Menu" },
  { icon: "Blank" },
  { icon: "ViewIcon", label: "ViewPage" },
  { icon: "PencilEditSquare", label: "EditPage" },
  { icon: "Sections" },
  { icon: "CaretDown" },
  { icon: "CaretUp" },

  // Action Icons
  { icon: "PencilEditSquare" },
  { icon: "ViewIcon" },
  { icon: "PencilIcon" },
  { icon: "CirclePlus" },
  { icon: "SquarePlus" },
  { icon: "WrenchIcon" },
  { icon: "SlidersIcon" },
  { icon: "MenuIcon" },
  { icon: "ClockIcon" },
  { icon: "InfoCircle" },
  { icon: "TrashCan" },
  { icon: "CircleCheck" },
  { icon: "CircleX" },
  { icon: "RemoveCircle" },
  { icon: "CancelCircle" },
  { icon: "FloppyDisk" },
  { icon: "CirclePlusDot" },
  { icon: "PencilSquare" },
  { icon: "Login" },
  { icon: "Reorder" },
  { icon: "Alert" },
  { icon: "TouchInteraction" },

  // Navigation Icons
  { icon: "ArrowDownSquare" },
  { icon: "ArrowUpSquare" },
  { icon: "ChevronDownSquare" },
  { icon: "ChevronUpSquare" },
  { icon: "ArrowUp" },
  { icon: "ArrowDown" },
  { icon: "ArrowRight" },
  { icon: "ArrowLeft" },

  // UI Icons
  { icon: "InfoSquare" },
  { icon: "MoreSquare" },
  { icon: "UserCircle" },
  { icon: "User" },
  { icon: "Tags" },
  { icon: "Copy" },
  { icon: "Paste" },
  { icon: "PDF" },
  { icon: "Printer" },
  { icon: "Add" },
  { icon: "XMark" },
  { icon: "Key" },
  { icon: "Lock" },
  { icon: "ArrowUpRight" },
  { icon: "Tile" },
  { icon: "AdjustmentsHorizontal" },
  { icon: "LinkSquare" },
  { icon: "Link" },
  { icon: "DraftPage" },
  { icon: "EllipsisVertical" },
  { icon: "Filter" },
  { icon: "LoadingHourGlass" },
  { icon: "Download1" },
  { icon: "Download" },
  { icon: "Upload" },
  { icon: "Search" },

  // Data/Table Icons
  { icon: "Refresh" },
  { icon: "Shield" },
  { icon: "TallyMark" },
  { icon: "LeftToRightListBullet" },
  { icon: "Sum" },
  { icon: "Avg" },
  { icon: "Group" },
  { icon: "SortAsc" },
  { icon: "SortDesc" },

  // Math Icons
  { icon: "Brackets" },
  { icon: "Divide" },
  { icon: "Multiplication" },
  { icon: "Minus" },

  // Page/Document Icons
  { icon: "Section" },
  { icon: "ListView" },

  // Special Icons
  { icon: "GlobalEditing" },
  { icon: "Database" },
  { icon: "HardDrive" },
  { icon: "Puzzle" },
  { icon: "Columns" },
  { icon: "AccessControl" },
  { icon: "MenuDots" },
  { icon: "CaretDownSolid" },
  { icon: "CaretUpSolid" },
  { icon: "Plus" },
  { icon: "Eye" },
  { icon: "EyeClosed" },

  // Shape Icons
  { icon: "Fill" },
  { icon: "Circle" },
  { icon: "Line" },

  // Map Icons
  { icon: "NavigationArrow" },
  { icon: "Home" },
  { icon: "MapLayers" },
  { icon: "Spinner" },
  { icon: "Sun" },
  { icon: "Moon" },
  // tessera v6 glyphs the map editor draws (2026-12-02, v6-glyphs-for-the-map-editor.md)
  { icon: "ChevronUp" },
  { icon: "EyeOff" },
  { icon: "Folder" },
  { icon: "GripVertical" },
  { icon: "Info" },
  { icon: "Maximize" },
  { icon: "Pencil" },
  { icon: "Star" },
  { icon: "Zap" },

]

// Build the iconSet by reducing over the iconList
const iconSet = iconList.reduce((icons, curr) => {
  const IconComp = IconDefs?.[curr.icon] || IconDefs.Default
  const exportName = curr.label || curr.icon
  icons[exportName] = (props) => <IconComp {...props} />
  return icons
}, {})

// Export combined Icons object
const Icons = {
  Default: IconDefs.Default,
  ...iconSet
}

export default Icons
