import { useEffect, useState } from 'react'
import type { EmailSummary } from '../../shared/schema.ts'
import { AddEmail } from './components/AddEmail.tsx'
import { ConnectionsView } from './components/ConnectionsView.tsx'
import { EmailView } from './components/EmailView.tsx'
import { Icon } from './components/Icon.tsx'
import { firstToReview, MailList } from './components/MailList.tsx'
import { Sidebar } from './components/Sidebar.tsx'
import { api } from './lib/api.ts'
import { go, useRoute } from './lib/route.ts'
import { subjectOf } from './lib/text.ts'
import { useApi } from './lib/useApi.ts'

const POLL_MS = 2_000
const HEALTH_POLL_MS = 30_000

export function App() {
  const route = useRoute()
  const [adding, setAdding] = useState(false)
  const health = useApi('health', api.health, HEALTH_POLL_MS)
  const emails = useApi('emails', api.emails, POLL_MS)
  // The graph only changes when an email starts or finishes its analysis.
  const analyzed = emails.data?.filter((e) => e.status === 'done').map((e) => e.id).join() ?? null
  const graph = useApi(analyzed, api.graph)

  const open = route.view === 'mail' ? emails.data?.find((e) => e.id === route.id) : undefined
  const title = open ? subjectOf(open) : route.view === 'connections' ? 'Connections' : 'Mailbox'
  useEffect(() => { document.title = `${title} - Mail Risk Intelligence` }, [title])

  const mailbox = (list: EmailSummary[]) => {
    const id = route.id ?? firstToReview(list)?.id ?? null
    return (
      <div className={`mailbox ${route.id ? 'open' : ''}`}>
        <MailList emails={list} selectedId={id} onAdd={() => setAdding(true)} />
        <div className="detail">
          {id && <EmailView id={id} summary={list.find((e) => e.id === id)} mailboxGraph={graph.data} onChanged={emails.reload} />}
        </div>
      </div>
    )
  }

  return (
    <div className="app">
      <Sidebar view={route.view} count={emails.data?.length ?? null} health={health.data} onAdd={() => setAdding(true)} />
      <main className="work">
        {emails.error && emails.data && <p className="notice bad strip" role="alert"><Icon name="alert" />{emails.error}</p>}
        {!emails.data ? <Loading error={emails.error} onRetry={emails.reload} />
          : route.view === 'connections'
            ? graph.data ? <ConnectionsView graph={graph.data} emails={emails.data} selectedId={route.id} /> : <Loading error={graph.error} onRetry={graph.reload} />
            : mailbox(emails.data)}
      </main>
      {adding && (
        <AddEmail
          onClose={() => setAdding(false)}
          onAdded={(email) => {
            setAdding(false)
            emails.reload()
            go('mail', email.id)
          }}
        />
      )}
    </div>
  )
}

function Loading({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  if (error) return <div className="empty" role="alert"><p>{error}</p><button className="ghost" onClick={onRetry}><Icon name="redo" />Try again</button></div>
  return <div className="skeleton page" role="status" aria-label="Loading"><i /><i /><i className="block" /><i /><i /></div>
}
