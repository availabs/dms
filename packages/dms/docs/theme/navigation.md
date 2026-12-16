# Theme, step 4: TopNav, SideNav and the logo

From the navigation demos on `components.html`. This is where earlier themes failed: the navs were written
with keys the components don't read (`wrapper`, `menu`, `menuItem`, `active`), so the live navs stayed in the
library's look. Use only the keys below, spelled exactly. The top-level keys are **`topnav`** and **`sidenav`**,
all lowercase.

Which nav shows, and the widgets in it, are set on `layout.options` ([layout.md](./layout.md)).

## `sidenav`

Each menu item renders as:

```html
<div class="subMenuParentWrapper">
  <div class="navitemSide | navitemSideActive">             <!-- _level_2.._4 variants for deeper items -->
    <div class="menuItemWrapper">                            <!-- or menuItemWrapper_level_N -->
      <div class="navItemRow">
        <svg class="menuIconSide | menuIconSideActive"/>     <!-- the item's icon, if any -->
        <a class="navItemContent navItemContent_level_N">Name</a>
        <div class="indicatorWrapper"><svg class="indicatorIconWrapper"/></div>  <!-- only with children -->
      </div>
      <div class="subMenuOuterWrapper">
        <div class="subMenuWrapper_1"> ...child items... </div>   <!-- _2, _3 for deeper menus -->
      </div>
    </div>
  </div>
</div>
```

`navitemSide` sits on the item **and its children**, so a background on it paints the whole open group. To style
just the item's own row, target it from there, as the library does:
`[&>div>div:first-child]:bg-[#e9eef2]`, or put the row's look on `navItemRow` and keep `navitemSide` for
text color and font.

| Key | What it styles |
|---|---|
| `layoutContainer1` | the space the rail takes beside the content, e.g. `lg:pl-64` |
| `layoutContainer2` | the rail's position: `fixed inset-y-0 left-0 w-64 max-lg:hidden` |
| `sidenavWrapper` | the rail itself: width, height, fill, border |
| `logoWrapper` | the logo area at the top |
| `itemsWrapper` | the scrolling list of items: padding |
| `menuItemWrapper`, `menuItemWrapper_level_1..4` | each item's inner block |
| `navitemSide`, `navitemSideActive` | a level-1 item, and the active one |
| `navitemSide_level_2..4`, `navitemSideActive_level_2..4` | deeper items, and the active ones. Set them: they outrank `navitemSide` for nested items |
| `navItemRow` | the row: icon, name, indicator. Its default has `gap-2.5`; mind it if your icon has its own margin |
| `navItemContent`, `navItemContent_level_1..4` | the item's name (the link) |
| `menuIconSide`, `menuIconSideActive`, `menuIconSide_level_2..4` | the item's icon, at rest and active |
| `forcedIcon`, `forcedIcon_level_1..4` | an icon **name** to show on every item that has none (for an icon-only rail) |
| `indicatorIcon`, `indicatorIconOpen` | icon **names** for a closed and an open parent (`ChevronRight`, `ChevronDown`) |
| `indicatorIconWrapper`, `indicatorWrapper` | the indicator's size and color; its padding |
| `subMenuWrapper_1..3` | the box holding a level's children: indent, guide line |
| `subMenuOuterWrapper`, `subMenuParentWrapper`, `subMenuTitle` | around the children; the outermost item block; a submenu's title (default hidden) |
| `subMenuActivate` | `"onClick"` (default) or `"onHover"`: what opens a parent |
| `sectionHeading`, `sectionDivider`, `navLabel` | a heading row among the items, a divider, a label row |
| `bottomMenuWrapper` | the widget area at the bottom (user menu) |
| `mobileBar`, `mobileBarMenu` | the bar shown instead of the rail on small screens |
| `mobileButtonStyle` | the **name of a `button` style** for the menu button (default `navMobile`) |
| `menuOpenIcon`, `menuCloseIcon` | icon names for that button |
| `mobileDrawer`, `mobileBackdrop`, `mobileDrawerPanel`, `mobileCloseWrapper` | the opened mobile menu |
| `topnavWrapper`, `topnavContent`, `topnavMenu`, `topmenuRightNavContainer`, `topnavMobileContainer` | a top bar the rail can draw; set them if it shows |

The library has more `sidenav` styles (`admin`, `icon rail`); they stay and are chosen by name.

## `topnav`

```json
"topnav": {
  "options": { "activeStyle": 0, "maxDepth": 2 },
  "styles": [{ "name": "default",
    "layoutContainer1": "sticky top-0 z-40",
    "layoutContainer2": "w-full bg-[#0b3d5c] border-b border-[#f2b134]",
    "topnavWrapper": "w-full h-16 flex items-center",
    "topnavContent": "flex items-center w-full h-full max-w-[1200px] mr-auto pl-12 pr-8 justify-between gap-4",
    "navitem": "flex items-center gap-1.5 px-3 py-2 text-[15px] text-white/80 hover:text-white cursor-pointer",
    "navitemActive": "flex items-center gap-1.5 px-3 py-2 text-[15px] text-white border-b-2 border-[#f2b134] cursor-pointer",
    "indicatorIcon": "ChevronDown", "indicatorIconOpen": "ChevronDown",
    "indicatorIconWrapper": "w-3.5 h-3.5 text-white/70" }]
}
```

| Key | What it styles |
|---|---|
| `layoutContainer1`, `layoutContainer2` | the bar's position (sticky) and its fill and border |
| `topnavWrapper`, `topnavContent` | the bar's height; the inner row: width, alignment, padding |
| `leftMenuContainer`, `centerMenuContainer`, `rightMenuContainer` | the three slots: logo, menu, widgets. The center's breakpoint (`hidden lg:flex`) decides when the menu collapses |
| `navitemWrapper`, `navitemWrapper_level_2`, `navitemWrapper_level_3` | around each item |
| `navitem`, `navitemActive` | an item and the active one, **at every level**: keep them free of level-1-only looks, or set the dropdown look on `navitemName_level_2` |
| `navitemContent` | the item's inner row |
| `navitemName`, `navitemName_level_2`, `navitemName_level_3` | the name; the level-2 and 3 names are the dropdown rows |
| `navitemDescription`, `navitemDescription_level_2`, `navitemDescription_level_3` | a line under the name (level 1 hidden by default) |
| `navIcon`, `navIconActive` | an item's icon |
| `navLabel` | a heading row among the items |
| `indicatorIcon`, `indicatorIconOpen`, `indicatorIconWrapper` | the dropdown caret: icon names, then its size and color |
| `subMenuWrapper`, `subMenuWrapper2` | the level-1 dropdown: its position, then its panel (fill, border, radius, shadow) |
| `subMenuWrapper_level_2`, `subMenuWrapper2_level_2` | the flyout from a level-2 item |
| `subMenuItemsWrapper`, `subMenuItemsWrapperParent` | the list inside a panel |
| `subMenuParentWrapper`, `subMenuParentContent`, `subMenuParentName`, `subMenuParentDesc`, `subMenuParentLink` | an optional header in the panel naming the parent (default hidden) |
| `mobileButtonContainer`, `mobileButtonStyle`, `menuOpenIcon`, `menuCloseIcon` | the mobile menu button: its wrapper, a `button` style name, icon names. The button style (default `navMobile`) must hide itself on wide screens (`lg:hidden`, or the breakpoint `mobileNavOpen` uses); a `navMobile` you rewrite without it shows the menu button on the desktop too |
| `mobileNavContainer`, `mobileNavOpen` | the opened mobile menu; `mobileNavOpen` is its breakpoint (`md:hidden`); match it to the center slot's |

`options.maxDepth` is how many levels of dropdown show (2 = one dropdown and one flyout).

## The buttons the navs use

The mobile menu button, the theme toggle and the user menu are `button` **named styles**. Restyle them by name in
`button.styles`, or the default look shows in the nav:

| Style name | Used for |
|---|---|
| `navMobile` | the mobile menu button in both navs |
| `themeToggle` | the light/dark toggle widget |
| `menuTrigger` | the "⋯" button that opens a menu |

```json
{ "name": "navMobile", "button": "inline-flex items-center justify-center w-10 h-10 rounded-[6px] text-white hover:bg-white/10" }
```

## The logo and the user menu

- **`logo`** sits in either nav. Set `title`, `titleWrapper`, `logoWrapper`, and `img` with `imgClass` (or
  `logoAltImg: "hidden"` with no image). The default title is "Admin". `img` is a draft file such as
  `"./images/logo.svg"` (`file_copy` it from the design system). See
  [tokens_to_classes.md](./tokens_to_classes.md).
- **`pages.userMenu`** styles the `UserMenu` widget: `userMenuContainer`, `userMenuWrapper`, `avatarWrapper`,
  `avatar`, `avatarIcon`, `infoWrapper`, `emailText`, `groupText`, `loginWrapper`, `loginLink`, `loginText`,
  `loginIcon`. Signed out, the login link shows; check both states.

## Check it

In `theme_preview`, with a menu that has a parent and children: the rail or bar wears the brand; the current page
is active at level 1 **and** at level 2 under an open parent; the indicator turns when the parent opens; the
dropdown panel (TopNav) is the brand's; at a phone width the menu button and the opened menu are the brand's;
the logo shows the site's name, not "Admin".

Next: [primitives.md](./primitives.md).
