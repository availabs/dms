# Static apps: plain HTML and JavaScript inside a DMS site

A **static app** is a folder of HTML, JavaScript, CSS and images shown on a page of a DMS site. There is no
React and no build step. The app keeps its data in DMS **records**, reached through a small script, the
**bridge** (`window.dms`), as whoever is signed in to the site. The app never holds the user's token: its
files are served from a second origin inside a sandboxed frame, and every data call is checked by the site
and judged by the server.

Use one for a small tool or a game. For content an author should edit, use the page pattern instead.

## Steps

1. **Create the app.**
   - With the MCP server, use `static_app_create { name, base_url }`.
   - In the admin, use Add pattern → **Static app**.
   - Its address is the base URL, e.g. `/reading`.
2. **Write its files.**
   - Write at least `dms-app.json` and `index.html`.
   - With the MCP server, use `static_app_write_file` for each file, or `static_app_push_dir` for a folder.
   - With the CLI, run `dms app push <folder> --pattern <name>`.
3. **Check it.**
   - With the MCP server, run `static_app_check`.
   - `static_app_url` tells you where to open it.
4. **Publish it** (optional; see [Publishing](#publishing-releases-and-rollback)). Until an app is published, its
   working files are what visitors get. Once it is, visitors get the published version and your edits stay
   private until you publish again.
   - With the CLI, `dms publish <folder>` does steps 1, 2 and 4 at once: it creates the app if it is missing,
     pushes the folder and publishes.
   - With the MCP server, use `static_app_publish`.
   - On a hub, from sign-up to a published app: [publishing.md](./publishing.md).

## The files

```
dms-app.json     {"name": "Notes", "entry": "index.html", "kinds": ["note"]}
index.html       loads /_app/_dms/bridge.js, then your script
app.js, style.css, images ...
```

- **`kinds`** lists every record kind the app reads or writes. The site refuses any other kind with
  `kind_not_declared`.
  - A kind is lowercase letters, digits and `_`, starting with a letter.
  - Adding a kind needs no server change: list it here and use it.
- **Load the bridge** with `<script src="/_app/_dms/bridge.js"></script>` before your own script. The path
  is absolute; the bridge is served from the same origin as your files.
- **Your own files:**
  - Reference them by relative path (`app.js`, `img/logo.png`).
  - Paths are relative, use `/`, and have no `..`.
  - Each file is at most 10 MB.
- **Getting files in** without a disk (logos, photos, fonts): `upload_link` gives the user a page to drop
  files into the app, `file_import` fetches an https file or a Google Font into it, and `file_copy` copies files
  between the app and a theme draft. Fonts and images only; see [files-in.md](./files-in.md).
- **What the page may load:**
  - Only your origin: no CDNs.
  - For Tailwind classes, load `<script src="/_app/_dms/tailwind.js"></script>`, Tailwind's in-browser
    compiler served beside the bridge. A design system is written this way: [design-systems.md](./design-systems.md).
  - No `fetch` to the DMS server; all data goes through `dms`.
  - Inline scripts and styles are allowed.

## The bridge

```js
await dms.ready
const me = await dms.user()                 // { id, email, groups } or null when signed out
const notes = dms.rows('note')
await notes.list()                          // [{ id, kind, created_by, created_at, updated_at, ...your fields }]
await notes.get(id)
await notes.create({ text: 'hi' })          // returns the row as stored
await notes.update(id, { done: true })      // merges these fields into the row
await notes.delete(id)
const stop = notes.subscribe((rows) => render(rows), 5000)   // re-lists every 5 s; stop() ends it
```

- **Fields** are plain JSON values.
- **Reserved keys** are dropped from what you write:
  - `id`, `kind`, `type`, `authPermissions`, `created_*`, `updated_*`.
- **A refused call** rejects with an `Error` whose `code` is one of:
  - `sign_in_required`
  - `refused` / `forbidden`: the server said no
  - `kind_not_declared`
  - `not_found`
  - `bad_request`
  - `too_large`
  - `not_in_dms`
  - `failed`

  Catch it and show a message.

## Who may do what

The server decides; the app only chooses what to show.

| Who | May |
|---|---|
| Everyone, signed out too | open the app (`view-app`) |
| Any signed-in user | list and read records, create records (`use-app`) |
| A record's creator | change and delete it |
| The user whose id is in a record's `owner_user_id` | change and delete it |
| Site admins, and groups given `manage-records` | change and delete every record; change the app's files (`edit-app`) |

So "everyone signed in sees the whole list, each person removes only their own" needs no setup at all.

To show a control only to its owner, compare `String(row.created_by) === String(me.id)`. Signed out,
`me` is `null` and `list()` returns `[]`.

An admin can change these grants on the app's Access page in the admin.

## Publishing, releases and rollback

The files you push are the app's **working files**. Publishing freezes them into a numbered, immutable
**release** and makes it the one visitors get:

- **Never published:** visitors get the working files, as soon as they are written (handy while you build).
- **Published:** visitors get the live release. Pushing more files changes only the working files; publish
  again to make version 2. Rolling back makes an older version live again; nothing is deleted.
- **Preview:** an editor opens the app's page with `?preview=working` (e.g. `/reading?preview=working`) to see
  the working files. The frame gets a signed link that lasts an hour. Keep paths **relative** in your files:
  an absolute `/_app/<app>/<instance>/x.js` always loads the live version.
- Each file's bytes are stored once (by SHA-256), so a release that changes one file stores one new file.

| | CLI | MCP |
|---|---|---|
| Publish the working files | `dms publish [folder]` (pushes the folder first, with removals) | `static_app_publish { name, note? }` |
| List versions | `dms releases [--name <app>]` | `static_app_releases { name }` |
| Roll back | `dms rollback [version] [--name <app>]` | `static_app_rollback { name, version? }` |
| Preview the working files | `dms preview [--name <app>]` | `static_app_preview { name }` |

`dms publish` stops before publishing if any file can't be pushed, so visitors never get a half-updated app.

Publishing, the releases list, rollback and preview need **`edit-app`** on the app, the verb that already lets
you change its files. On a hub, an account whose email isn't confirmed yet can't publish (when the hub sends
mail).

### The endpoints (JSON, on the DMS server, signed in with your token)

| Call | Body | Answer |
|---|---|---|
| `POST /_dms/apps/<app>/static/<instance>/publish` | `{ "note"?: text }` | `{ version, release_id, files, new_blobs, url }` |
| `GET /_dms/apps/<app>/static/<instance>/releases` | | `{ live: { version, release_id } \| null, releases: [{ version, release_id, created_at, created_by, note, files }] }`, newest first |
| `POST /_dms/apps/<app>/static/<instance>/rollback` | `{ "version"?: n }` | `{ version, release_id, previous, url }`; no version: the release before the live one |
| `POST /_dms/apps/<app>/static/<instance>/preview` | | `{ url, expires_at }` |
| `GET /_dms/apps/<app>/static/<instance>/live` | | `{ origin, published, version, release_id, manifest }` (open to whoever may open the app) |

`<instance>` is the app's instance name (the `hello` of `site|hello:pattern`). Errors are
`{ error }` with 400 (a bad name or value), 401 (not signed in), 403 (no `edit-app`; `code: "email_unverified"`
when the email must be confirmed first), 404 (no such app or version) or 409 (nothing to publish, nothing to roll
back to). `url` is the live address on the content origin.

### What is stored

| Row | Data |
|---|---|
| `{instance}\|blob` | `{ sha256, content, encoding, mime, size }`: one file's bytes. Never changed or deleted through the row API. |
| `{instance}\|release` | `{ version, files: { path: blob_id }, mimes?, created_at, created_by, note }`. Written only by the server. |
| the pattern row | `live_release`: the live release's row id. Changing it needs `edit-app` (not just `edit-pattern`). |

### Caching

- A version has its own address, `/_app_v/<version>/<app>/<instance>/…`, cached for good. The app page frames
  the live version there.
- `/_app/<app>/<instance>/…` is the live version, revalidated on each load.
- Working files and previews are never cached.

## Its own origin

When the server's `DMS_APP_CONTENT_ORIGIN` is a template such as `https://{app}--{instance}.usercontent.example.org`,
**each app has its own origin**: apps can't read each other's `localStorage`, cookies or caches. A local
multi-tenant server does this by itself, at `http://<app>--<instance>.localhost:<content port>` (browsers send
`*.localhost` to your own machine, no DNS needed).

- In a host name, `_` is written `-u` and `-` is written `-h`: the app `my_site`'s `notes` is
  `my-usite--notes.…`.
- A name with capital letters, or one too long for a host label (63 characters for app, separator and instance
  together), has no origin of its own, and the page says the server can't show it.
- On an app's own origin only that app's files are served; another app's path there is 404.

## A complete example

`dms-app.json`
```json
{ "name": "Notes", "entry": "index.html", "kinds": ["note"] }
```

`index.html`
```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Notes</title>
  <link rel="stylesheet" href="style.css">
  <script src="/_app/_dms/bridge.js"></script>
</head>
<body>
  <main>
    <p id="who">Checking who you are…</p>
    <form id="add" class="when-signed-in">
      <input id="text" placeholder="Write a note" autocomplete="off">
      <button type="submit">Add</button>
    </form>
    <p id="problem" role="alert"></p>
    <ul id="notes"></ul>
  </main>
  <script src="app.js"></script>
</body>
</html>
```

`app.js`
```js
const notes = dms.rows('note')
const $ = (id) => document.getElementById(id)
let me = null

const show = (e) => { $('problem').textContent = e ? e.message : '' }

async function refresh() {
  try { $('notes').replaceChildren(...(await notes.list()).map(item)); show(null) } catch (e) { show(e) }
}

function item(note) {
  const li = document.createElement('li')
  const text = document.createElement('span')
  text.textContent = note.text                      // textContent, never innerHTML, for user text
  li.append(text)
  if (me && String(note.created_by) === String(me.id)) {
    const del = document.createElement('button')
    del.textContent = 'Delete'
    del.onclick = async () => { try { await notes.delete(note.id); refresh() } catch (e) { show(e) } }
    li.append(del)
  }
  return li
}

$('add').onsubmit = async (e) => {
  e.preventDefault()
  const text = $('text').value.trim()
  if (!text) return
  try { await notes.create({ text }); $('text').value = ''; refresh() } catch (err) { show(err) }
}

;(async () => {
  await dms.ready
  me = await dms.user()
  document.body.classList.toggle('signed-in', !!me)
  $('who').textContent = me ? `Signed in as ${me.email}.` : 'Sign in to add notes.'
  refresh()
})()
```

`style.css`
```css
body { font: 15px/1.5 system-ui, sans-serif; margin: 0; }
main { max-width: 36rem; margin: 2rem auto; padding: 0 1rem; }
.when-signed-in { display: none; }
.signed-in .when-signed-in { display: flex; gap: .5rem; }
li { display: flex; gap: .5rem; align-items: center; }
li span { flex: 1; }
#problem { color: #b42318; }
```

## Gotchas

- **Hiding things:** a CSS `display` rule beats the `hidden` attribute. `form { display: flex }` shows a form
  marked `hidden`. Hide signed-out controls with a class, as in the example, or add
  `[hidden] { display: none !important; }`.
- **User text** goes in with `textContent`, never `innerHTML`.
- **Private apps:** an app must stay viewable by `public` to load. Its files are served to a signed-out
  reader; the records are still protected.
- **Shared storage:** unless the server gives each app its own origin ([Its own origin](#its-own-origin)), all
  apps on one server share their origin, and so share `localStorage`. Keep no secrets there.
- **Rendering:** the site's server render shows only a placeholder for the app; it runs in the browser.
