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
 * Catches one slip (arclne.com, acrline.com) and the real name on a foreign domain (arcline-pay.com).
 * Two slips would catch a little more fraud, but also ordinary names: archive.org is two away from arcline.
 */
export function imitatedDomain(domain: string, orgDomains: string[]): string | null {
  if (isOrgDomain(domain, orgDomains)) return null
  const words = domain.split(/[.-]/)
  return orgDomains.find((org) => {
    const name = registeredLabel(org)
    return words.some((word) => word === name || (name.length >= 4 && isOneSlipAway(word, name)))
  }) ?? null
}

// shortcut: assumes a one-part suffix (.com, not .co.uk), use the public suffix list if that matters.
const registeredLabel = (domain: string): string => domain.split('.').at(-2) ?? domain

/** True when one letter was added, dropped or replaced, or two neighbours were swapped. */
function isOneSlipAway(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const [restA, restB] = [a.slice(i), b.slice(i)]
  return restA.slice(1) === restB || restA === restB.slice(1) || restA.slice(1) === restB.slice(1)
    || (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2))
}
