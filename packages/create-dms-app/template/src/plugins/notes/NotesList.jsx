import React from 'react'
import { ThemeContext, getComponentTheme } from '@availabs/dms'
import defaultTheme from './defaultTheme'

// Route components get the rows (`dataItems`), `apiUpdate` to write, and `can(op, row)`: may this user
// do this? `can` reads the rules in notes.format.js and the grants an admin made, the same way the server
// does, so a button shown here is one the server will accept.
export default function NotesList({ dataItems, apiUpdate, can }) {
  const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
  const { Button, Input, Textarea } = UI
  const t = { ...defaultTheme.notesList, ...getComponentTheme(themeFromContext, 'notes.notesList') }

  const [title, setTitle] = React.useState('')
  const [body, setBody] = React.useState('')
  const [problem, setProblem] = React.useState('')
  // the note being edited: { id, title, body }, or null
  const [draft, setDraft] = React.useState(null)

  const notes = (Array.isArray(dataItems) ? dataItems : []).filter(n => n?.id && n.id !== 'no-access')

  // The server decides whether a write is allowed; a refusal arrives here as an error.
  const write = async (args, failed) => {
    setProblem('')
    try { await apiUpdate(args); return true }
    catch (e) { setProblem(`${failed}: ${e?.message || 'the server refused'}`); return false }
  }
  const add = async () => {
    if (!title.trim()) return
    if (await write({ data: { title: title.trim(), body } }, "Couldn't post the note")) { setTitle(''); setBody('') }
  }
  // an edit is the same call with the row's `id`; only the fields sent are changed
  const save = async () => {
    if (await write({ data: { id: draft.id, title: draft.title.trim(), body: draft.body } }, "Couldn't save the note")) setDraft(null)
  }
  const remove = note => write({ data: { id: note.id }, requestType: 'delete' }, "Couldn't delete the note")

  return (
    <div className={t.wrapper}>
      <h1 className={t.heading}>Notes</h1>
      {can('create') && (
        <div className={t.form}>
          <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Title" />
          <Textarea value={body} onChange={e => setBody(e.target.value)} placeholder="Note" />
          <div className={t.formRow}><Button onClick={add} disabled={!title.trim()}>Post note</Button></div>
        </div>
      )}
      {problem && <p className={t.problem}>{problem}</p>}
      {notes.length === 0 && <p className={t.empty}>No notes yet.</p>}
      <div className={t.list}>
        {notes.map(note => draft?.id === note.id ? (
          <div key={note.id} className={t.note}>
            <Input value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} placeholder="Title" />
            <Textarea value={draft.body} onChange={e => setDraft({ ...draft, body: e.target.value })} placeholder="Note" />
            <div className={t.actions}>
              <Button activeStyle="plain" onClick={() => setDraft(null)}>Cancel</Button>
              <Button onClick={save} disabled={!draft.title.trim()}>Save</Button>
            </div>
          </div>
        ) : (
          <div key={note.id} className={t.note}>
            <div className={t.noteHeader}>
              <span className={t.noteTitle}>{note.title}</span>
              <span className={t.actions}>
                {can('edit', note) && <Button activeStyle="plain" onClick={() => setDraft({ id: note.id, title: note.title || '', body: note.body || '' })}>Edit</Button>}
                {can('delete', note) && <Button activeStyle="plain" onClick={() => remove(note)}>Delete</Button>}
              </span>
            </div>
            {note.body && <p className={t.noteBody}>{note.body}</p>}
          </div>
        ))}
      </div>
    </div>
  )
}
