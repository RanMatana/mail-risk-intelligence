import type { EmailDetail, EmailStatus, EmailSummary, Extraction, GraphNode, RiskCategory, RiskLevel } from '../../../shared/schema.ts'

export const LEVEL_LABEL: Record<RiskLevel, string> = { high: 'High', medium: 'Medium', low: 'Low', none: 'No risk' }

export const CATEGORY_LABEL: Record<RiskCategory, string> = {
  routine: 'Routine', unusual: 'Unusual', payment_fraud: 'Payment fraud', phishing: 'Phishing', data_theft: 'Data theft',
  market_abuse: 'Market abuse', threat: 'Threat', harassment: 'Harassment', bribery: 'Bribery', reported_misconduct: 'Reported misconduct',
}

export const STAGE_LABEL: Record<Exclude<EmailStatus, 'done' | 'failed'>, string> = {
  queued: 'Waiting', extracting: 'Reading the email', assessing: 'Assessing the risk',
}

export const isPending = (email: Pick<EmailSummary, 'status'>) => email.status !== 'done' && email.status !== 'failed'

export const senderOf = (email: Pick<EmailSummary, 'from'>) => email.from ?? 'Unknown sender'
export const subjectOf = (email: Pick<EmailSummary, 'subject'>) => email.subject || 'No subject'

const parse = (iso: string | null) => {
  const date = iso ? new Date(iso) : null
  return date && !Number.isNaN(date.getTime()) ? date : null
}
export const shortDate = (iso: string | null) =>
  parse(iso)?.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) ?? ''
export const fullDate = (iso: string | null) =>
  parse(iso)?.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) ?? 'No date'

export function initials(address: string): string {
  const [first = '?', second] = address.split('@')[0]!.split(/[.\-_\s]+/).filter(Boolean)
  return ((first[0] ?? '?') + (second?.[0] ?? first[1] ?? '')).toUpperCase()
}

export const words = (value: string) => value.replace(/[_-]+/g, ' ')

/** Addresses are long, so next to other names only the part before the @ is shown. */
export const nodeLabel = (node: Pick<GraphNode, 'name'>) => (node.name.includes('@') ? node.name.split('@')[0]! : node.name)

export const shorten = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value)

export interface Part {
  text: string
  changed: boolean
}

/** `actual` split into parts, marking what differs from `expected`. An empty changed part is a missing letter. */
export function domainDiff(expected: string, actual: string): Part[] {
  const common = Array.from({ length: expected.length + 1 }, () => new Array<number>(actual.length + 1).fill(0))
  for (let i = expected.length - 1; i >= 0; i--) {
    for (let j = actual.length - 1; j >= 0; j--) {
      common[i]![j] = expected[i] === actual[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!)
    }
  }
  const parts: Part[] = []
  const push = (text: string, changed: boolean) => {
    const last = parts.at(-1)
    if (last && last.changed === changed && text && last.text) last.text += text
    else parts.push({ text, changed })
  }
  let i = 0
  let j = 0
  while (i < expected.length || j < actual.length) {
    if (i < expected.length && expected[i] === actual[j]) {
      push(actual[j]!, false)
      i++
      j++
    } else if (j < actual.length && (i >= expected.length || common[i]![j + 1]! >= common[i + 1]![j]!)) {
      push(actual[j++]!, true)
    } else {
      push('', true)
      i++
    }
  }
  return parts
}

/** The passages the assessment rests on. */
export const evidenceTerms = (email: Pick<EmailDetail, 'extraction' | 'level'>): string[] => {
  if (!email.extraction || !email.level || email.level === 'none') return []
  const { quotes, amounts, accounts }: Extraction = email.extraction.data
  return [...quotes, ...amounts.map((a) => a.text), ...accounts.filter((a) => a.kind !== 'invoice').map((a) => a.id)]
}

/** Text split into marked and unmarked parts. Quotes may differ from the source in spacing and quote style. */
export function markTerms(text: string, terms: string[]): Part[] {
  const patterns = terms.map((term) => term.trim()).filter((term) => term.length > 2).sort((a, b) => b.length - a.length).map((term) =>
    term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['‘’]/g, "['‘’]").replace(/["“”]/g, '["“”]').replace(/[-–—]/g, '[-–—]').replace(/\s+/g, '\\s+'))
  if (!patterns.length) return [{ text, changed: false }]
  return text.split(new RegExp(`(${patterns.join('|')})`, 'gi'))
    .map((part, index) => ({ text: part, changed: index % 2 === 1 }))
    .filter((part) => part.text)
}
