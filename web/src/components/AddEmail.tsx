import { useEffect, useRef, useState, type DragEvent, type SyntheticEvent } from 'react'
import type { EmailSummary } from '../../../shared/schema.ts'
import { api } from '../lib/api.ts'
import { Icon } from './Icon.tsx'

const MAX_BYTES = 5 * 1024 * 1024
const ACCEPTED = /\.(eml|pdf|txt)$/i

interface Props {
  onClose: () => void
  onAdded: (email: EmailSummary) => void
}

export function AddEmail({ onClose, onAdded }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [text, setText] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [dragging, setDragging] = useState(false)

  useEffect(() => dialog.current?.showModal(), [])

  const choose = (chosen: File | undefined) => {
    if (!chosen) return
    const problem = !ACCEPTED.test(chosen.name) ? 'Choose an .eml, .pdf or .txt file.' : chosen.size > MAX_BYTES ? 'This file is over 5 MB.' : null
    setError(problem)
    setFile(problem ? null : chosen)
  }
  const drop = (event: DragEvent) => {
    event.preventDefault()
    setDragging(false)
    choose(event.dataTransfer.files[0])
  }
  const submit = async (event: SyntheticEvent) => {
    event.preventDefault()
    if (!file && !text.trim()) {
      setError('Paste an email or choose a file first.')
      return
    }
    setSending(true)
    setError(null)
    try {
      onAdded(await (file ? api.addFile(file) : api.addText(text)))
    } catch (failure) {
      setError((failure as Error).message)
      setSending(false)
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="add-title" onClose={onClose} onClick={(e) => e.target === dialog.current && !text && !file && dialog.current?.close()}>
      <form onSubmit={submit} noValidate>
        <h2 id="add-title">Add email</h2>
        {!file && (
          <>
            <label htmlFor="paste">Paste the email text</label>
            <textarea id="paste" value={text} onChange={(e) => setText(e.target.value)} placeholder={'From: …\nTo: …\nSubject: …'} />
          </>
        )}
        <label className={`drop ${dragging ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={drop}>
          <Icon name="file" />
          <span><b>{file ? file.name : 'Choose a file or drop it here'}</b><small>{file ? 'Select to choose another file' : '.eml, .pdf or .txt, up to 5 MB'}</small></span>
          <input type="file" accept=".eml,.pdf,.txt" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = '' }} />
        </label>
        {file && <button type="button" className="link" onClick={() => setFile(null)}>Paste text instead</button>}
        {error && <p className="notice bad" role="alert"><Icon name="alert" />{error}</p>}
        <div className="actions">
          <button type="button" className="plain" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="primary" disabled={sending}>{sending ? 'Adding…' : 'Analyze email'}</button>
        </div>
      </form>
    </dialog>
  )
}
