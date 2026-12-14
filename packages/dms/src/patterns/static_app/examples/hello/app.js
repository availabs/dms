// A static app: plain JavaScript, no build. Everything it reads or writes goes through `dms`
// (the bridge, /_app/_dms/bridge.js), as whoever is signed in to the DMS site around it.
const notes = dms.rows('note')
const $ = (id) => document.getElementById(id)
let me = null

function show(problem) { $('problem').textContent = problem ? problem.message : '' }

async function refresh() {
  try {
    const rows = await notes.list()
    $('notes').replaceChildren(...rows.map(row))
    show(null)
  } catch (e) { show(e) }
}

function row(note) {
  const li = document.createElement('li')
  li.dataset.id = note.id
  const text = document.createElement('span')
  text.textContent = note.text
  li.append(text)
  const mine = me && String(note.created_by) === String(me.id)
  if (mine) {
    const edit = document.createElement('button')
    edit.textContent = 'Edit'
    edit.onclick = async () => {
      const next = prompt('Change the note', note.text)
      if (next == null) return
      try { await notes.update(note.id, { text: next }); refresh() } catch (e) { show(e) }
    }
    const del = document.createElement('button')
    del.textContent = 'Delete'
    del.onclick = async () => { try { await notes.delete(note.id); refresh() } catch (e) { show(e) } }
    li.append(edit, del)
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
  me = await dms.user()
  $('who').textContent = me ? `Signed in as ${me.email}.` : 'Not signed in: sign in to add notes.'
  refresh()
})()
