import type { Extraction, RawEmail } from '../../shared/schema.ts'
import { amountValue, entityKey } from '../storage/entityKey.ts'

const AMOUNT = /(?:US)?[$€£₪]\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:thousand|million|billion|[KMB])\b)?|\b(?:USD|EUR|GBP|ILS)\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s?(?:USD|EUR|GBP|ILS|dollars|euros|pounds|shekels)\b/gi
const BANK_ACCOUNT = /\b(?:account|acct)\.?\s*(?:number|no\.?|ending(?:\s+in)?|#)?\s*[:#]?\s*(\d{4,17})\b/gi
const IBAN = /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}\b/g
const ROUTING = /\brouting\s*(?:number|no\.?|#)?\s*[:#]?\s*(\d{9})\b/gi
const INVOICE = /#?\b([A-Z]{2,5}-\d{3,})\b/g
const LINK = /\bh(?:tt|xx)ps?:\/\/[^\s<>"')\]]+/gi

export const sourceText = (email: RawEmail): string =>
  [email.from, ...email.to, email.date, email.subject, email.body, ...email.attachments.flatMap((a) => [a.filename, a.text])]
    .filter(Boolean).join('\n')

type Facts = Pick<Extraction, 'amounts' | 'accounts' | 'links'>

/** Facts with a fixed format. Code finds these reliably, so they never depend on the model. */
export function findFacts(text: string): Facts {
  const accounts = [
    ...[...text.matchAll(BANK_ACCOUNT)].map((m) => ({ id: m[1]!, kind: 'bank_account' as const, context: around(text, m) })),
    ...[...text.matchAll(IBAN)].map((m) => ({ id: m[0], kind: 'bank_account' as const, context: around(text, m) })),
    ...[...text.matchAll(ROUTING)].map((m) => ({ id: m[1]!, kind: 'routing' as const, context: around(text, m) })),
    ...[...text.matchAll(INVOICE)].map((m) => ({ id: m[1]!, kind: 'invoice' as const, context: around(text, m) })),
  ]
  return {
    amounts: uniqueBy([...text.matchAll(AMOUNT)].map((m) => ({ text: m[0].trim(), context: around(text, m) })), amountId),
    accounts: uniqueBy(accounts, accountId),
    links: [...new Set((text.match(LINK) ?? []).map((link) => link.replace(/[.,;]+$/, '')))],
  }
}

/** Drops anything the model claims that is not in the email, and adds the facts it missed. */
export function groundExtraction(output: Extraction, email: RawEmail): Extraction {
  const text = sourceText(email)
  const haystack = normalize(text)
  const inSource = (value: string) => value.trim() !== '' && haystack.includes(normalize(value))
  const facts = findFacts(text)
  const sourceAmounts = new Set(facts.amounts.map(amountId))

  return {
    ...output,
    // Headers are known, so the model only fills them in when they are missing.
    sender: email.from ?? (output.sender && inSource(output.sender) ? output.sender : null),
    recipients: email.to.length ? email.to : output.recipients.filter(inSource),
    date: email.date ?? output.date,
    subject: email.subject ?? output.subject,
    amounts: uniqueBy([...output.amounts.filter((a) => sourceAmounts.has(amountId(a)) || (amountValue(a.text) !== null && inSource(a.text))), ...facts.amounts], amountId),
    // Code comes first: when both found an id, the pattern knows its kind better than the model.
    accounts: uniqueBy([...facts.accounts, ...output.accounts.filter((a) => /^#?[\w-]*\d[\w-]*$/.test(a.id) && inSource(a.id))], accountId),
    links: facts.links,
    dates: uniqueBy(output.dates.filter((d) => inSource(d.text)), (d) => normalize(d.text)),
    mentions: uniqueBy(output.mentions.filter((m) => inSource(m.name) && !m.name.includes('@') && !/^[a-z]/.test(m.name)), (m) => entityKey(m.type, m.name)),
    attachments: output.attachments.filter((a) => email.attachments.some((source) => source.filename === a.filename)),
    quotes: [...new Set(output.quotes)].filter(inSource),
  }
}

const amountId = (a: { text: string }) => entityKey('amount', a.text)
const accountId = (a: { id: string }) => entityKey('account', a.id)

const normalize = (value: string) =>
  value.normalize('NFKC').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim()

/** The sentence a match sits in, for showing next to the fact. */
function around(text: string, match: RegExpMatchArray): string {
  const start = Math.max(...['. ', '\n', '? ', '! '].map((end) => text.lastIndexOf(end, match.index!) + end.length), 0)
  const rest = text.slice(match.index! + match[0].length).search(/[.?!](\s|$)|\n/)
  const end = rest === -1 ? text.length : match.index! + match[0].length + rest
  return text.slice(text.lastIndexOf('\n', match.index!) === -1 && start < 2 ? 0 : start, end).trim().slice(0, 240)
}

function uniqueBy<T>(items: T[], id: (item: T) => string): T[] {
  const seen = new Set<string>()
  return items.filter((item) => !seen.has(id(item)) && seen.add(id(item)))
}
