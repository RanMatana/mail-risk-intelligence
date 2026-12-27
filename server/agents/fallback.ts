import {
  maxLevel, type Assessment, type EntityRef, type Extraction, type RawEmail, type Relationship, type RiskLevel, type Signal,
} from '../../shared/schema.ts'
import { findFacts, sourceText } from './facts.ts'

// Used when the model is unavailable. It is meant to be useful and honest, not clever: the UI marks its results.

const RULES: { tag: string; level: RiskLevel; label: string; pattern: RegExp }[] = [
  { tag: 'threat-language', level: 'high', label: 'a threat', pattern: /know where (you|your)\b|you'?ll regret|watch your back|won'?t like how|\b(hurt|harm) you\b/i },
  { tag: 'mnpi-risk', level: 'high', label: 'a tip ahead of market news', pattern: /pick up (some |a few )?shares|before the market|(announcement|deal).{0,80}\bshares\b/is },
  { tag: 'data-exfiltration', level: 'high', label: 'company material being taken', pattern: /taking copies|copies of .{0,60}contracts|before I (officially )?(resign|leave)/is },
  { tag: 'credential-theft', level: 'high', label: 'a request to confirm a login', pattern: /(verify your identity|reset your password|confirm your (account|password)).{0,120}(link|https?:|hxxps?:)/is },
  { tag: 'misconduct-report', level: 'medium', label: 'a report of possible misconduct', pattern: /no clear business reason|don'?t want to give my name|whistleblow|report(ing)? (fraud|misconduct)/i },
  { tag: 'payment-fraud', level: 'medium', label: 'new payment details', pattern: /(new|updated|changed).{0,30}(account|bank|payment) (details|account|provider)/is },
  { tag: 'secrecy', level: 'medium', label: 'a request for secrecy', pattern: /delete this|don'?t (loop in|tell|reply to this)|keep this between us/i },
  { tag: 'urgency', level: 'low', label: 'time pressure', pattern: /\burgent\b|cannot wait|\bimmediately\b|before (noon|12 ?pm)|within 24 hours/i },
]

const sentences = (text: string) => text.split(/(?<=[.?!])\s+|\n+/).map((s) => s.trim()).filter(Boolean)

export function fallbackExtraction(email: RawEmail): Extraction {
  const flagged = sentences(email.body).filter((s) => RULES.some((rule) => rule.pattern.test(s)))
  return {
    sender: email.from,
    recipients: email.to,
    date: email.date,
    subject: email.subject,
    summary: sentences(email.body).slice(0, 2).join(' ').slice(0, 300),
    requests: [],
    ...findFacts(sourceText(email)),
    dates: [],
    mentions: [],
    attachments: email.attachments.map((a) => ({ filename: a.filename, summary: a.text.slice(0, 160) })),
    quotes: flagged.slice(0, 4),
  }
}

export function fallbackAssessment({ extraction, signals }: { extraction: Extraction; signals: Signal[] }): Assessment {
  const text = [extraction.subject, extraction.summary, ...extraction.requests, ...extraction.quotes].join('\n')
  const hits = RULES.filter((rule) => rule.pattern.test(text))
  const level = hits.reduce<RiskLevel>((current, hit) => maxLevel(current, hit.level), 'none')
  const reasons = [
    ...signals.map((s) => s.detail),
    ...(hits.length ? [`The wording matches ${hits.map((h) => h.label).join(', ')}.`] : []),
  ]

  const sender = extraction.sender?.toLowerCase()
  const amounts: EntityRef[] = extraction.amounts.map((a) => ({ name: a.text, type: 'amount' }))
  const accounts: EntityRef[] = extraction.accounts.map((a) => ({ name: a.id, type: 'account' }))
  const relationships: Relationship[] = sender
    ? [
        ...extraction.recipients.map((r) => ({ source: sender, type: 'emails', target: r.toLowerCase(), evidence: extraction.subject ?? 'Email' })),
        ...extraction.amounts.map((a) => ({ source: sender, type: 'mentions_amount', target: a.text, evidence: a.context })),
        ...extraction.accounts.map((a) => ({ source: sender, type: 'references', target: a.id, evidence: a.context })),
      ]
    : []
  return {
    level,
    rationale: reasons.join(' ') || 'No known risk pattern was found. A keyword check can miss context, so read the email.',
    tags: hits.map((h) => h.tag),
    entities: [...amounts, ...accounts, ...extraction.mentions],
    relationships,
  }
}
