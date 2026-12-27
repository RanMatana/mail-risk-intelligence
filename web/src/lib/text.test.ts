import { expect, test } from 'vitest'
import { parseRoute } from './route.ts'
import { domainDiff, initials, markTerms } from './text.ts'

const show = (parts: { text: string; changed: boolean }[]) => parts.map((p) => (p.changed ? `[${p.text}]` : p.text)).join('')

test.each([
  ['arcline.com', 'arcl[]ne[-corp].com', 'arclne-corp.com'],
  ['arcline.com', 'arcl[l]ine[-portal].com', 'arclline-portal.com'],
  ['arcline.com', 'arcline.com', 'arcline.com'],
])('domainDiff shows what differs from %s: %s', (expected, shown, actual) => {
  const parts = domainDiff(expected, actual)
  expect(parts.map((p) => p.text).join('')).toBe(actual)
  expect(show(parts)).toBe(shown)
})

test('markTerms finds quotes despite line breaks, quote style and case, and keeps the text intact', () => {
  const text = 'Hi. Don’t tell\nanyone, send $5.00 (now).'
  const parts = markTerms(text, ["don't tell anyone", '$5.00', 'not there'])
  expect(show(parts)).toBe('Hi. [Don’t tell\nanyone], send [$5.00] (now).')
  expect(parts.map((p) => p.text).join('')).toBe(text)
  expect(markTerms(text, [])).toEqual([{ text, changed: false }])
})

test('initials and routes survive odd input', () => {
  expect([initials('r.tanaka@x.com'), initials('hr@x.com'), initials('Unknown sender'), initials('')]).toEqual(['RT', 'HR', 'US', '?'])
  expect(parseRoute('#/mail/E001')).toEqual({ view: 'mail', id: 'E001' })
  expect(parseRoute('#/connections')).toEqual({ view: 'connections', id: null })
  expect(parseRoute('#/mail/%E0%A4%A')).toEqual({ view: 'mail', id: null })
})
