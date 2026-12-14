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
- **What the page may load:**
  - Only your origin: no CDNs.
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
- **Shared storage:** all apps on one server share their origin, and so share `localStorage`. Keep no secrets
  there.
- **Rendering:** the site's server render shows only a placeholder for the app; it runs in the browser.
