import { request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { EmailDetail, RawEmail } from '../shared/schema.ts'
import { domainOf } from './agents/domains.ts'
import { findFacts } from './agents/facts.ts'
import { LlmClient } from './agents/llm.ts'
import { createApp } from './api/app.ts'
import { htmlToText, parseUpload } from './ingestion/parse.ts'
import { Pipeline } from './pipeline/pipeline.ts'
import { openDatabase } from './storage/db.ts'
import { EmailRepository } from './storage/repository.ts'

// Attacks that worked against an earlier version, one test for each.
let server: Server
let repository: EmailRepository
let pipeline: Pipeline

beforeEach(async () => {
  repository = new EmailRepository(openDatabase(':memory:'))
  const llm = new LlmClient({ baseUrl: 'http://127.0.0.1:9/v1', model: 'none', apiKey: '', timeoutMs: 500 })
  pipeline = new Pipeline(repository, llm, ['arcline.com'])
  server = createApp({ repository, pipeline, llm }).listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
})
afterEach(() => { server.close() })

const analyze = async (email: Partial<RawEmail>): Promise<EmailDetail> => {
  const id = repository.insert({ from: 'ap@vendor.com', to: ['pay@arcline.com'], date: null, subject: 'Invoice', body: '', attachments: [], ...email })
  pipeline.enqueue(id)
  await pipeline.idle()
  return repository.detail(id)!
}
const codes = (email: EmailDetail) => email.assessment!.signals.map((s) => s.code)
const eml = (...lines: string[]) => new TextEncoder().encode(['From: x@vendor.com', 'MIME-Version: 1.0', ...lines].join('\r\n'))

const send = (method: string, path: string, headers: Record<string, string>) => new Promise<number>((resolve, reject) => {
  request({ port: (server.address() as AddressInfo).port, host: '127.0.0.1', method, path, headers }, (res) => { res.resume(); resolve(res.statusCode!) })
    .on('error', reject).end()
})

test('hostile text is scanned in linear time', () => {
  const n = 200_000
  const texts = [
    `account${' '.repeat(n)}x`, `routing${'\n'.repeat(n)}x`, '1,'.repeat(n / 2), `http://a${'.'.repeat(n)}x`, 'account 12345 $5 '.repeat(n / 17),
  ]
  const pages = ['<'.repeat(n), '\f'.repeat(n), '<style '.repeat(n / 7), `<a href=${'x'.repeat(n)}`, '<a href='.repeat(n / 8), ' \n'.repeat(n / 2)]
  const started = performance.now()
  for (const text of texts) findFacts(text)
  for (const page of pages) htmlToText(page)
  domainOf(`a@${'>'.repeat(n)}x`)
  // Each of these took seconds to hours before. The limit is loose so a busy machine does not fail the test.
  expect(performance.now() - started).toBeLessThan(3_000)
})

test('another website cannot read the mailbox or start work', async () => {
  repository.insert({ from: null, to: [], date: null, subject: null, body: 'x', attachments: [] }, 'E001')
  expect(await send('GET', '/api/emails', { Host: 'evil.example' })).toBe(403)
  expect(await send('POST', '/api/emails/E001/reprocess', { 'Sec-Fetch-Site': 'cross-site' })).toBe(403)
  expect(await send('GET', '/api/emails', { Host: 'localhost:3001', 'Sec-Fetch-Site': 'same-origin' })).toBe(200)
})

test('a backdated email is still compared with what came before it', async () => {
  await analyze({ date: '2026-05-04T00:00:00Z', body: 'Pay $900 to account 11112222.' })
  const fraud = { date: '2000-01-04T00:00:00Z', body: 'Pay $900 to account 99998888.' }
  expect(codes(await analyze(fraud))).toContain('changed_account')
  // The first attempt must not make the new account look familiar.
  expect(codes(await analyze(fraud))).toContain('changed_account')
})

test('a link is found by its address, not by its text, also when the plain part looks harmless', async () => {
  const email = await parseUpload('a.eml', eml(
    'Content-Type: multipart/alternative; boundary=x', '', '--x', 'Content-Type: text/plain', '', 'See you at lunch',
    '--x', 'Content-Type: text/html', '', '<p><a class="b" href="https://arclne&#46;com/login">Open portal</a></p>', '--x--', '',
  ))
  expect(email.body).toContain('Open portal')
  expect(codes(await analyze(email))).toContain('lookalike_link')
})

test('a request hidden behind pages of filler is not reported as checked', async () => {
  const email = await analyze({ body: `${'All good. '.repeat(1_300)}Please read this.` })
  expect(codes(email)).toEqual(['not_fully_checked'])
  expect(email.level).toBe('low')
  expect(codes(await analyze({ body: 'All good.' }))).toEqual([])
})
