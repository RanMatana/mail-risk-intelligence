const PERSONAL_PROVIDERS = new Set([
  'gmail.com', 'fastmail.com', 'protonmail.com', 'proton.me', 'outlook.com', 'hotmail.com', 'yahoo.com', 'icloud.com', 'aol.com',
])
const SHARED_MAILBOX = /(^|[.-])(all|staff|team|finance|billing|accounts?|payable|hr|it|notifications?|compliance|security|alerts?|support|info|sales|admin|no-?reply|helpdesk|legal)([.-]|$)/

export const domainOf = (address: string): string => address.split('@').at(-1)!.trim().toLowerCase().split(/[>\s]/)[0]!

export const isPersonalProvider = (domain: string): boolean => PERSONAL_PROVIDERS.has(domain)

export const isSharedMailbox = (address: string): boolean => SHARED_MAILBOX.test(address.split('@')[0]!.toLowerCase())

export const isOrgDomain = (domain: string, orgDomains: string[]): boolean =>
  orgDomains.some((org) => domain === org || domain.endsWith(`.${org}`))

/** "northgate-suppliers.com" -> "Northgate Suppliers" */
export function organizationName(domain: string): string {
  return registeredLabel(domain).split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}

/**
 * The organisation domain that `domain` imitates, or null.
 * Catches misspellings (arclne.com) and the real name on a foreign domain (arcline-pay.com).
 */
export function imitatedDomain(domain: string, orgDomains: string[]): string | null {
  if (isOrgDomain(domain, orgDomains)) return null
  const words = domain.split(/[.-]/)
  return orgDomains.find((org) => {
    const name = registeredLabel(org)
    const tolerance = name.length >= 6 ? 2 : name.length >= 4 ? 1 : 0
    return words.some((word) => Math.abs(word.length - name.length) <= tolerance && editDistance(word, name) <= tolerance)
  }) ?? null
}

// shortcut: assumes a one-part suffix (.com, not .co.uk), use the public suffix list if that matters.
const registeredLabel = (domain: string): string => domain.split('.').at(-2) ?? domain

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    previous = current
  }
  return previous[b.length]!
}
