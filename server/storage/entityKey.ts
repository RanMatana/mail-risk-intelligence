import type { EntityType } from '../../shared/schema.ts'

const COMPANY_SUFFIX = /[\s,]+(inc|incorporated|corp|corporation|co|company|ltd|limited|llc|plc|gmbh|industries|group)\.?$/

/**
 * Identity of an entity across emails: "Meridian Corp" and "Meridian" are one organization.
 * shortcut: string normalization only, add an alias table when two spellings of one person must merge.
 */
export function entityKey(type: EntityType, name: string): string {
  let key = name.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ')
  if (type === 'organization') {
    key = key.replace(/-/g, ' ')
    while (COMPANY_SUFFIX.test(key)) key = key.replace(COMPANY_SUFFIX, '')
  }
  if (type === 'amount') return amountKey(key)
  if (type === 'account') return key.replace(/^(account|acct|routing|invoice)\s*(number|no\.?|ending)?\s*(in\s+)?/, '').replace(/[#*\s]/g, '')
  return key
}

const SCALE: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, billion: 1e9 }

/** Numeric value of "$1.2M", "47,300.00 USD" and similar, or null. */
export function amountValue(text: string): number | null {
  const match = /(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|m|million|b|billion)?\b/i.exec(text)
  if (!match?.[1]) return null
  const value = Number(match[1].replace(/,/g, ''))
  return Number.isFinite(value) ? value * (SCALE[match[2]?.toLowerCase() ?? ''] ?? 1) : null
}

function amountKey(text: string): string {
  const value = amountValue(text)
  if (value === null) return text
  const currency = /€|eur/i.test(text) ? 'eur' : /£|gbp|pound/i.test(text) ? 'gbp' : /₪|ils|shekel/i.test(text) ? 'ils' : 'usd'
  return `${currency}:${value}`
}
