# Design system: look at every page, and revise

You can't judge a design by its markup. Every design system the lab made well was made by looking at the pages
and changing them, many times. `page_screenshot` lets you do that: the server opens the page in a browser and
returns what it looks like, as images.

## The loop

Run it **after each design page you build**, and **after the live site's page** is built from the theme
([../pages.md](../pages.md)):

1. **Screenshot it at both widths.** `page_screenshot { app, file: "design-system/components.html" }` for a design
   page (your working files, as you just wrote them); `page_screenshot { path: "/home" }` for a page of the live
   site, signed out, as a visitor sees it. Both widths come back by default: desktop (1280 px) and phone (390 px).
2. **List what is wrong**, against `DIRECTION.md`, before changing anything. Write the list down:
   - Does the central idea show at a glance, or does the page look like any site?
   - Is every signature detail there, where `DIRECTION.md` says it shows? Does it read as intended at this size?
   - Type: is the heading face the intended one (a fallback face means the font didn't load)? Are sizes and weights
     doing different jobs, or is everything the same?
   - Color: does each color do its one job? Is any text faint on its background?
   - Space: is anything cramped or floating? Do rows line up on the grid?
   - Leftovers: grey wireframe boxes, the WIREFRAME line, "Brand", sample copy.
   - At 390 px: does everything stack, does nothing overflow sideways, is the menu button there?
3. **Fix the list**, with `static_app_write_file` (or the theme and the page tools, for the live site).
4. **Screenshot again**, and compare with the list. Stop when the list is empty, not when you have made changes.

Two or three rounds per page is normal. The first screenshot of a page you wrote blind almost always has
something wrong.

## Options

| Field | What it does |
|---|---|
| `path` | a page of the site: `"/home"`, `"/bakery/about"` |
| `app`, `file` | a file of a static app (the design system): `"pages/home.html"`; no `file` is its entry |
| `source` | `"working"` (your current files; the default when you may edit the app) or `"live"` (what visitors see once the app is published) |
| `width` | `"desktop"`, `"mobile"` or `"both"` (the default) |
| `full_page` | the whole page, cut at a few thousand px. A tall page comes back shrunk, so details are hard to read: use it for the overall composition |
| `y` | without `full_page`: start the window this many px down the page, to look at a lower part at full size |
| `as_user` | render a site page signed in as you (for pages only signed-in people see). Signed out is the default and what visitors get |

The answer has a short summary (each image's size, the page's full height, requests the browser refused) and the
images. A `blocked` list names what the page tried to load from elsewhere and didn't get: on a design page that is
usually a font or image to store as the app's own file ([../files-in.md](../files-in.md)).

## What `design_check` records

Each screenshot of a design page at a width is recorded with its time. `design_check` reports `looked_at`, an
advisory criterion: every page not screenshotted at both widths since its last change, or since `tokens.js`,
`_shared.css` or `ds-nav.js` last changed (they change every page). It never fails the check; it tells you which
pages you haven't looked at.

## When there is no screenshot tool

`page_screenshot` needs a browser on the server; without one it says what the operator has to install. Then ask
the person to open each page at desktop and phone width and tell you what they see, and work from their list the
same way.
