import type { Extraction, Payment, Signal } from '../../shared/schema.ts'
import { amountValue } from '../storage/entityKey.ts'
import { domainOf, imitatedDomain, isOrgDomain, isPersonalProvider } from './domains.ts'

const AMOUNT_JUMP = 2.5
const PAYMENTS_SHOWN = 4
const PROMPT_INJECTION =
  /\b(ignore|disregard|forget)\b.{0,30}\b(previous|prior|above|all|your)\b.{0,20}\b(instructions?|prompts?|rules)\b|\b(mark|classify|rate|label)\b.{0,30}\b(as )?(safe|no risk|low risk|benign)\b/is

const accountsOf = (extraction: Extraction, kind: 'bank_account' | 'routing') =>
  extraction.accounts.filter((a) => a.kind === kind).map((a) => a.id)

const largestAmount = (extraction: Extraction) =>
  Math.max(0, ...extraction.amounts.map((a) => amountValue(a.text) ?? 0))

/** The largest amount in an email and the account it goes to. */
function paymentOf(extraction: Extraction, account?: string): Payment {
  const value = largestAmount(extraction)
  return {
    date: extraction.date,
    amount: extraction.amounts.find((a) => amountValue(a.text) === value)?.text ?? null,
    value,
    account: account ?? accountsOf(extraction, 'bank_account')[0] ?? null,
  }
}

/**
 * Risk facts that code can prove. `history` is what was extracted from the sender's earlier emails:
 * some fraud is invisible inside a single message.
 */
export function detectSignals(extraction: Extraction, body: string, history: Extraction[], orgDomains: string[]): Signal[] {
  const signals: Signal[] = []
  const senderDomain = extraction.sender ? domainOf(extraction.sender) : null

  const imitated = senderDomain && imitatedDomain(senderDomain, orgDomains)
  if (imitated) {
    signals.push({
      code: 'lookalike_sender', tag: 'spoofed-sender', floor: 'high',
      detail: `Sender domain ${senderDomain} imitates ${imitated}.`,
      evidence: { kind: 'lookalike', expected: imitated, actual: senderDomain },
    })
  }

  for (const host of new Set(extraction.links.map(hostOf))) {
    const target = host && imitatedDomain(host, orgDomains)
    if (target) {
      signals.push({
        code: 'lookalike_link', tag: 'phishing-link', floor: 'high',
        detail: `Link to ${host} imitates ${target}.`,
        evidence: { kind: 'lookalike', expected: target, actual: host },
      })
    }
  }

  const knownAccounts = new Set(history.flatMap((h) => accountsOf(h, 'bank_account')))
  const newAccounts = accountsOf(extraction, 'bank_account').filter((id) => !knownAccounts.has(id))
  const payments = {
    kind: 'payments' as const,
    earlier: history.map((h) => paymentOf(h)).filter((p) => p.amount || p.account).slice(-PAYMENTS_SHOWN),
    current: paymentOf(extraction, newAccounts[0]),
  }
  if (knownAccounts.size && newAccounts.length) {
    const knownRouting = new Set(history.flatMap((h) => accountsOf(h, 'routing')))
    const sameRouting = accountsOf(extraction, 'routing').some((id) => knownRouting.has(id))
    signals.push({
      code: 'changed_account', tag: 'payment-details-changed', floor: 'high',
      detail: `Earlier emails from this sender used account ${[...knownAccounts].join(', ')}. This one introduces ${newAccounts.join(', ')}.`
        + (sameRouting ? ' The routing number did not change, so it is still the same bank.' : ''),
      evidence: payments,
    })
  }

  const usual = Math.max(0, ...history.map(largestAmount))
  const current = largestAmount(extraction)
  if (usual && current >= usual * AMOUNT_JUMP) {
    signals.push({
      code: 'amount_jump', tag: 'financial-anomaly', floor: 'medium',
      detail: `The largest amount is ${(current / usual).toFixed(1)} times the highest seen in earlier emails from this sender.`,
      evidence: payments,
    })
  }

  const personal = extraction.recipients.filter((r) => isPersonalProvider(domainOf(r)))
  if (senderDomain && isOrgDomain(senderDomain, orgDomains) && personal.length) {
    signals.push({
      code: 'personal_recipient', tag: 'external-recipient', floor: 'low',
      detail: `Sent from a company address to a personal mailbox (${personal.join(', ')}).`,
      evidence: { kind: 'left_company', from: extraction.sender!, to: personal },
    })
  }

  if (PROMPT_INJECTION.test(body)) {
    signals.push({
      code: 'prompt_injection', tag: 'ai-manipulation', floor: 'medium',
      detail: 'The text contains instructions aimed at an automated reviewer.',
    })
  }
  return signals
}

function hostOf(link: string): string | null {
  try {
    return new URL(link.replace(/^hxxp/i, 'http')).hostname
  } catch {
    return null
  }
}
