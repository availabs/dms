import React from 'react'
import { ThemeContext, getComponentTheme } from '@availabs/dms'
import defaultTheme from './defaultTheme'

// Route components get the rows (`dataItems`), the signed-in `user`, and `apiUpdate` to write.
export default function NotesList({ dataItems, user, apiUpdate }) {
  const { theme: themeFromContext = {}, UI } = React.useContext(ThemeContext) || {}
  const { Button, Input, Textarea } = UI
  const t = { ...defaultTheme.notesList, ...getComponentTheme(themeFromContext, 'notes.notesList') }

  const [title, setTitle] = React.useState('')
  const [body, setBody] = React.useState('')
  const [problem, setProblem] = React.useState('')

  const notes = (Array.isArray(dataItems) ? dataItems : []).filter(n => n?.id && n.id !== 'no-access')
  const signedIn = !!user?.authed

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
  const remove = note => write({ data: { id: note.id }, requestType: 'delete' }, "Couldn't delete the note")

  return (
    <div className={t.wrapper}>
      <h1 className={t.heading}>Notes</h1>
      {signedIn && (
        <div className={t.form}>
          <Input value={title} onChange={e => setTitle(e.target.value)} placeholder="Title" />
          <Textarea value={body} onChange={e => setBody(e.target.value)} placeholder="Note" />
          <div className={t.formRow}><Button onClick={add} disabled={!title.trim()}>Post note</Button></div>
        </div>
      )}
      {problem && <p className={t.problem}>{problem}</p>}
      {notes.length === 0 && <p className={t.empty}>No notes yet.</p>}
      <div className={t.list}>
        {notes.map(note => (
          <div key={note.id} className={t.note}>
            <div className={t.noteHeader}>
              <span className={t.noteTitle}>{note.title}</span>
              {signedIn && <Button activeStyle="plain" onClick={() => remove(note)}>Delete</Button>}
            </div>
            {note.body && <p className={t.noteBody}>{note.body}</p>}
          </div>
        ))}
      </div>
    </div>
  )
}
