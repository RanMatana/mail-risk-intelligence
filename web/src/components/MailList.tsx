import { useMemo, useState, type KeyboardEvent } from 'react'
import type { EmailSummary } from '../../../shared/schema.ts'
import { href } from '../lib/route.ts'
import { CATEGORY_LABEL, isPending, LEVEL_LABEL, senderOf, shortDate, STAGE_LABEL, subjectOf } from '../lib/text.ts'
import { Avatar } from './Avatar.tsx'
import { Icon } from './Icon.tsx'
import { RiskBadge, Working } from './Risk.tsx'

const GROUPS: { title: string; has: (email: EmailSummary) => boolean }[] = [
  { title: 'Being analyzed', has: isPending },
  { title: 'Could not be analyzed', has: (e) => e.status === 'failed' },
  { title: 'High risk', has: (e) => e.status === 'done' && e.level === 'high' },
  { title: 'Medium risk', has: (e) => e.status === 'done' && e.level === 'medium' },
  { title: 'Low risk', has: (e) => e.status === 'done' && e.level === 'low' },
  { title: 'No risk', has: (e) => e.status === 'done' && e.level === 'none' },
]

/** What a reviewer should see first when nothing is selected: the most serious finished email. */
export const firstToReview = (emails: EmailSummary[]): EmailSummary | undefined =>
  GROUPS.slice(2).map((group) => emails.find(group.has)).find(Boolean) ?? emails[0]

interface Props {
  emails: EmailSummary[]
  selectedId: string | null
  onAdd: () => void
}

export function MailList({ emails, selectedId, onAdd }: Props) {
  const [query, setQuery] = useState('')
  const groups = useMemo(() => {
    const found = emails.filter((email) => searchText(email).includes(query.trim().toLowerCase()))
    return GROUPS.map(({ title, has }) => ({ title, emails: found.filter(has) })).filter((group) => group.emails.length)
  }, [emails, query])
  const high = emails.filter((e) => e.status === 'done' && e.level === 'high').length

  return (
    <section className="list" aria-label="Emails">
      <div className="list-head">
        <h1>Mailbox</h1>
        <p>{emails.length ? `${high} of ${emails.length} are high risk` : 'No email yet'}</p>
        <div className="search">
          <Icon name="search" />
          <input type="search" aria-label="Search mail" placeholder="Search sender, subject or risk" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      </div>
      <div className="rows" onKeyDown={moveBetweenRows}>
        {groups.map((group) => (
          <section key={group.title} aria-label={group.title}>
            <h2 className="group">{group.title}<span className="num">{group.emails.length}</span></h2>
            <ul>{group.emails.map((email) => <Row key={email.id} email={email} selected={email.id === selectedId} />)}</ul>
          </section>
        ))}
        {!emails.length && (
          <div className="empty"><p>Add an email to find out whether it is risky, and why.</p><button className="primary" onClick={onAdd}>Add email</button></div>
        )}
        {emails.length > 0 && !groups.length && (
          <div className="empty" role="status"><p>No email matches “{query}”.</p><button className="ghost" onClick={() => setQuery('')}>Clear search</button></div>
        )}
      </div>
    </section>
  )
}

function Row({ email, selected }: { email: EmailSummary; selected: boolean }) {
  return (
    <li>
      <a className="row" href={href('mail', email.id)} aria-current={selected || undefined}>
        <Avatar address={senderOf(email)} />
        <span className="row-text">
          <span className="top"><span className="cut">{senderOf(email)}</span><span className="num">{shortDate(email.date ?? email.receivedAt)}</span></span>
          <span className="subject cut">{subjectOf(email)}</span>
          <span className="meta"><Status email={email} /></span>
        </span>
      </a>
    </li>
  )
}

function Status({ email }: { email: EmailSummary }) {
  if (email.status === 'failed') return <span className="failed"><Icon name="alert" />Analysis failed</span>
  if (email.status !== 'done') return email.status === 'queued' ? <span>Waiting</span> : <Working>{STAGE_LABEL[email.status]}</Working>
  return (
    <>
      {email.level && <RiskBadge level={email.level} />}
      {email.category && email.category !== 'routine' && <span className="cut">{CATEGORY_LABEL[email.category]}</span>}
    </>
  )
}

const searchText = (email: EmailSummary) =>
  [email.from, email.subject, email.category && CATEGORY_LABEL[email.category], email.level && `${LEVEL_LABEL[email.level]} risk`, ...email.tags]
    .join(' ').toLowerCase()

function moveBetweenRows(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('.row')]
  const index = rows.indexOf(document.activeElement as HTMLElement)
  if (index === -1) return
  event.preventDefault()
  rows[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus()
}
