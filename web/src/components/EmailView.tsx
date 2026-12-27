import { useEffect, useRef, useState } from 'react'
import { maxLevel } from '../../../shared/levels.ts'
import type { EmailDetail, EmailSummary, Extraction, Graph } from '../../../shared/schema.ts'
import { api } from '../lib/api.ts'
import { href } from '../lib/route.ts'
import { CATEGORY_LABEL, evidenceTerms, fullDate, isPending, LEVEL_LABEL, markTerms, senderOf, STAGE_LABEL, subjectOf } from '../lib/text.ts'
import { useApi } from '../lib/useApi.ts'
import { Avatar } from './Avatar.tsx'
import { EmailConnections } from './EmailConnections.tsx'
import { Evidence } from './Evidence.tsx'
import { Icon } from './Icon.tsx'
import { RiskBars, Working } from './Risk.tsx'

interface Props {
  id: string
  /** From the polled list. A change of status is what makes the detail load again. */
  summary: EmailSummary | undefined
  mailboxGraph: Graph | null
  onChanged: () => void
}

export function EmailView({ id, summary, mailboxGraph, onChanged }: Props) {
  const { data, error, reload } = useApi(`${id}:${summary?.status}`, (signal) => api.email(id, signal))
  const [actionError, setActionError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const email = data?.id === id ? data : null
  const loaded = email !== null

  // On a phone the email replaces the list, so a screen reader has to be taken there.
  useEffect(() => {
    if (loaded && matchMedia('(max-width: 760px)').matches && location.hash.includes(id)) heading.current?.focus()
  }, [id, loaded])
  useEffect(() => setActionError(null), [id])

  const back = <a className="back" href={href('mail')}><Icon name="back" />Mailbox</a>
  if (!email) {
    return (
      <article className="read">
        {back}
        {error
          ? <div className="empty" role="alert"><h1>Email not shown</h1><p>{error}</p><button className="ghost" onClick={reload}><Icon name="redo" />Try again</button></div>
          : <DetailSkeleton />}
      </article>
    )
  }

  const analyzeAgain = async () => {
    setSending(true)
    setActionError(null)
    try {
      await api.reprocess(id)
      onChanged()
      reload()
    } catch (failure) {
      setActionError((failure as Error).message)
    } finally {
      setSending(false)
    }
  }
  const pending = isPending(email)

  return (
    <>
      <article className="read">
        {back}
        <div className="headline">
          <h1 ref={heading} tabIndex={-1}>{subjectOf(email)}</h1>
          {!pending && <button className="ghost" onClick={analyzeAgain} disabled={sending}><Icon name="redo" />Analyze again</button>}
        </div>
        <div className="people">
          <Avatar address={senderOf(email)} />
          <div className="who"><b>{senderOf(email)}</b><p>{email.to.length ? `To ${email.to.join(', ')}` : 'No recipient given'}</p></div>
          <time className="num" dateTime={email.date ?? undefined}>{fullDate(email.date)}</time>
        </div>
        {actionError && <p className="notice bad" role="alert"><Icon name="alert" />{actionError}</p>}
        <div aria-live="polite"><Verdict email={email} /></div>
        <Letter email={email} />
        {!pending && email.extraction && <Facts data={email.extraction.data} />}
      </article>
      {!pending && email.status === 'done' && <EmailConnections graph={email.graph} mailboxGraph={mailboxGraph} tags={email.tags} />}
    </>
  )
}

function Verdict({ email }: { email: EmailDetail }) {
  if (email.status === 'failed') {
    return (
      <section className="verdict lv-none"><div className="verdict-top">
        <div className="kind"><Icon name="alert" />This email could not be analyzed</div>
        <p>{email.error ?? 'Something went wrong.'} The email is saved. Select “Analyze again” to retry.</p>
      </div></section>
    )
  }
  if (email.status !== 'done' || !email.assessment) {
    return (
      <section className="verdict lv-none"><div className="verdict-top">
        {email.status === 'queued' ? <span className="wait idle">Waiting for the emails before it</span> : <Working>{STAGE_LABEL[email.status as 'extracting']}</Working>}
        <p>The risk level appears here. This can take up to a minute.</p>
      </div></section>
    )
  }
  const { level, agentLevel, category, rationale } = email.assessment
  const raised = level !== agentLevel && maxLevel(level, agentLevel) === level
  return (
    <section className={`verdict lv-${level}`} aria-label="Assessment">
      <div className="verdict-top">
        <div className="kind"><RiskBars level={level} />{level === 'none' ? 'No risk found' : `${LEVEL_LABEL[level]} risk${category === 'routine' ? '' : `: ${CATEGORY_LABEL[category].toLowerCase()}`}`}</div>
        <p>{rationale}</p>
      </div>
      <Evidence email={email} />
      {raised && !email.degraded && (
        <p className="foot">The AI rated this {LEVEL_LABEL[agentLevel].toLowerCase()}. The rules for this kind of email raised it to {LEVEL_LABEL[level].toLowerCase()}.</p>
      )}
      {email.degraded && <p className="foot">The AI model did not answer, so simple rules were used. Treat this as a first guess and analyze again later.</p>}
    </section>
  )
}

function Letter({ email }: { email: EmailDetail }) {
  const terms = isPending(email) ? [] : evidenceTerms(email)
  return (
    <section className={`letter lv-${email.level ?? 'none'}`}>
      <h2>Original email</h2>
      <p>{email.body ? <Marked text={email.body} terms={terms} /> : 'This email has no text.'}</p>
      {email.attachments.map((file) => (
        <div className="file" key={file.filename}>
          <header><Icon name="file" />{file.filename}</header>
          <p>{file.text ? <Marked text={file.text} terms={terms} /> : 'No text could be read from this file.'}</p>
        </div>
      ))}
    </section>
  )
}

const Marked = ({ text, terms }: { text: string; terms: string[] }) => (
  <>{markTerms(text, terms).map((part, i) => (part.changed ? <mark key={i}>{part.text}</mark> : part.text))}</>
)

function Facts({ data }: { data: Extraction }) {
  const kind = { bank_account: 'Bank account', routing: 'Routing number', invoice: 'Invoice', reference: 'Reference' }
  const rows: [string, { value: string; note?: string }[]][] = [
    ['Asks for', data.requests.map((value) => ({ value }))],
    ['Amounts', data.amounts.map((a) => ({ value: a.text, note: a.context }))],
    ['Dates', data.dates.map((d) => ({ value: d.text, note: d.context }))],
    ['Numbers', data.accounts.map((a) => ({ value: a.id, note: kind[a.kind] }))],
    // Shown as text on purpose: links in a suspicious email must not be one click away.
    ['Links', data.links.map((value) => ({ value }))],
    ['Files', data.attachments.map((a) => ({ value: a.filename, note: a.summary }))],
  ]
  return (
    <section className="facts">
      <h2>Extracted facts</h2>
      <dl>
        <div><dt>Summary</dt><dd>{data.summary}</dd></div>
        {rows.filter(([, items]) => items.length).map(([label, items]) => (
          <div key={label}><dt>{label}</dt>{items.map(({ value, note }, i) => <dd key={i}>{value}{note && note !== value && <small>{note}</small>}</dd>)}</div>
        ))}
      </dl>
    </section>
  )
}

const DetailSkeleton = () => (
  <div className="skeleton" role="status" aria-label="Loading the email"><i /><i /><i className="block" /><i /><i /><i /></div>
)
