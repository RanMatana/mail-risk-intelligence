import type { EmailDetail, Payment, Signal, SignalEvidence } from '../../../shared/schema.ts'
import { domainDiff, shortDate } from '../lib/text.ts'
import { Icon } from './Icon.tsx'

type Of<K extends SignalEvidence['kind']> = Extract<SignalEvidence, { kind: K }>

/** Shows the proof behind the verdict: what code measured, or the sender's own words when there is nothing to measure. */
export function Evidence({ email }: { email: EmailDetail }) {
  const signals = email.assessment?.signals ?? []
  const quotes = email.extraction?.data.quotes.slice(0, 2) ?? []
  if (!signals.length) {
    // When the quotes are most of a short email, the marked original right below already shows them.
    const isWholeEmail = quotes.join('').length > email.body.length * 0.6
    if (email.level === 'none' || !quotes.length || isWholeEmail) return null
    return (
      <section className="proof">
        <h2>In the sender’s words</h2>
        {quotes.map((quote) => <blockquote key={quote} className="quote">{quote}</blockquote>)}
      </section>
    )
  }
  // A changed account and a jump in the amount come from the same payments, so they share one block.
  const payments = signals.filter((s) => s.evidence?.kind === 'payments')
  return (
    <>
      {signals.map((signal) => {
        if (signal.evidence?.kind === 'payments') return signal === payments[0] ? <Payments key={signal.code} evidence={signal.evidence} signals={payments} /> : null
        return <SignalProof key={signal.code + signal.detail} signal={signal} />
      })}
    </>
  )
}

function SignalProof({ signal }: { signal: Signal }) {
  const { evidence } = signal
  if (evidence?.kind === 'lookalike') return <Lookalike evidence={evidence} isLink={signal.code === 'lookalike_link'} />
  if (evidence?.kind === 'left_company') return <LeftCompany evidence={evidence} />
  return <section className="proof"><p>{signal.detail}</p></section>
}

function Lookalike({ evidence: { expected, actual }, isLink }: { evidence: Of<'lookalike'>; isLink: boolean }) {
  return (
    <section className="proof">
      <h2>{isLink ? 'The link leads to a domain that is not yours' : 'The sender’s domain is not yours'}</h2>
      <dl className="spell">
        <dt>Yours</dt><dd>{expected}</dd>
        <dt>{isLink ? 'Link' : 'Sender'}</dt>
        <dd>
          <span className="sr">{actual}</span>
          <span aria-hidden="true">
            {domainDiff(expected, actual).map((part, i) =>
              part.changed ? <i key={i} className={part.text ? undefined : 'gap'} title={part.text ? undefined : 'Missing letter'}>{part.text}</i> : part.text)}
          </span>
        </dd>
      </dl>
    </section>
  )
}

function Payments({ evidence: { earlier, current }, signals }: { evidence: Of<'payments'>; signals: Signal[] }) {
  const changed = signals.some((s) => s.code === 'changed_account')
  const jumped = signals.some((s) => s.code === 'amount_jump')
  const max = Math.max(current.value, ...earlier.map((p) => p.value))
  const row = (payment: Payment, isCurrent: boolean, key: string | number) => (
    <li key={key} className={`${isCurrent && jumped ? 'jumped' : ''} ${isCurrent && changed ? 'changed' : ''}`}>
      <span className="d">{shortDate(payment.date) || (isCurrent ? 'Now' : 'Earlier')}</span>
      <span className="track">
        <span className="bar" style={{ width: `calc((100% - 84px) * ${max ? payment.value / max : 0})` }} />
        <span className="amt">{payment.amount ?? 'No amount'}</span>
      </span>
      {payment.account && <span className="acct">Account {payment.account}</span>}
    </li>
  )
  return (
    <section className="proof">
      <h2>Same sender, different {changed && jumped ? 'account and amount' : changed ? 'account' : 'amount'}</h2>
      <ul className="pay num">
        {earlier.map((payment, i) => row(payment, false, i))}
        {row(current, true, 'current')}
      </ul>
      {signals.map((s) => <p key={s.code} className="note">{s.detail}</p>)}
    </section>
  )
}

function LeftCompany({ evidence: { from, to } }: { evidence: Of<'left_company'> }) {
  return (
    <section className="proof">
      <h2>Sent out of the company</h2>
      <div className="border">
        <div><span>Company address</span><b><Address value={from} /></b></div>
        <Icon name="right" />
        <div><span>Personal mailbox</span>{to.map((address) => <b key={address}><Address value={address} /></b>)}</div>
      </div>
    </section>
  )
}

/** Lets a long address wrap at the @, not in the middle of a word. */
function Address({ value }: { value: string }) {
  const [name, domain] = value.split('@')
  return domain ? <>{name}<wbr />@{domain}</> : value
}
