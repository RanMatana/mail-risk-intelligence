import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { EmailDetail, EmailSummary, Graph } from '../../shared/schema.ts'
import { LlmClient } from '../agents/llm.ts'
import { seedMailbox } from '../ingestion/seed.ts'
import { Pipeline } from '../pipeline/pipeline.ts'
import { openDatabase } from '../storage/db.ts'
import { EmailRepository } from '../storage/repository.ts'
import { createApp } from './app.ts'

// The whole stack over real HTTP with the model switched off: port 9 refuses connections.
let server: Server
let base: string
let repository: EmailRepository
let pipeline: Pipeline

beforeEach(async () => {
  repository = new EmailRepository(openDatabase(':memory:'))
  const llm = new LlmClient({ baseUrl: 'http://127.0.0.1:9/v1', model: 'none', apiKey: '', timeoutMs: 500 })
  pipeline = new Pipeline(repository, llm, ['arcline.com'])
  server = createApp({ repository, pipeline, llm }).listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`
})
afterEach(async () => {
  await pipeline.idle()
  server.close()
})

const get = async <T>(path: string) => (await (await fetch(base + path)).json()) as T
const paste = (body: string) => fetch(`${base}/emails`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
const upload = (filename: string, content: BodyInit) => fetch(`${base}/emails/upload`, {
  method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Filename': encodeURIComponent(filename) }, body: content,
})

test('without a model, the seed mailbox still gets a full and clearly marked result', async () => {
  seedMailbox(repository)
  pipeline.resume()
  await pipeline.idle()
  const emails = await get<EmailSummary[]>('/emails')
  expect(emails).toHaveLength(10)
  expect(emails.every((e) => e.status === 'done' && e.degraded)).toBe(true)
  const levels = Object.fromEntries(emails.map((e) => [e.id, e.level]))
  expect(levels).toMatchObject({ E001: 'high', E002: 'none', E004: 'high', E007: 'none', E008: 'high', E009: 'none' })
  expect((await get<Health>('/health')).llm.available).toBe(false)

  const graph = await get<Graph>('/graph')
  const ids = new Set(graph.nodes.map((n) => n.id))
  expect(graph.edges.every((e) => ids.has(e.source) && ids.has(e.target))).toBe(true)
  expect(graph.nodes.find((n) => n.name === '6621')?.emailIds.toSorted()).toEqual(['E004', 'E009'])
})
type Health = { llm: { available: boolean } }

test('a pasted email with headers goes through the pipeline', async () => {
  const response = await paste(JSON.stringify({ text: 'From: Eve <eve@arclne.com>\nTo: ap@arcline.com\nSubject: Pay\n\nWire $5,000 now.' }))
  expect(response.status).toBe(202)
  const { id } = (await response.json()) as EmailSummary
  await pipeline.idle()
  expect(await get<EmailDetail>(`/emails/${id}`)).toMatchObject({ from: 'eve@arclne.com', subject: 'Pay', status: 'done', level: 'high' })
})

test('an .eml file keeps its headers and readable attachments', async () => {
  const eml = [
    'From: a@vendor.com', 'To: b@arcline.com', 'Subject: Hi', 'Date: Tue, 02 Jun 2026 08:00:00 +0000', 'MIME-Version: 1.0',
    'Content-Type: multipart/mixed; boundary=x', '', '--x', 'Content-Type: text/html', '', '<p>Hello<script>bad()</script> there</p>',
    '--x', 'Content-Type: text/plain', 'Content-Disposition: attachment; filename="n.txt"', '', 'Account ending 1234', '--x--', '',
  ].join('\r\n')
  const { id } = (await (await upload('mail.eml', eml)).json()) as EmailSummary
  await pipeline.idle()
  const email = await get<EmailDetail>(`/emails/${id}`)
  expect(email).toMatchObject({ from: 'a@vendor.com', date: '2026-06-02T08:00:00.000Z', attachments: [{ filename: 'n.txt', text: 'Account ending 1234' }] })
  expect(email.body).toContain('Hello')
  expect(email.body).not.toContain('bad()')
  expect(email.extraction?.data.accounts[0]?.id).toBe('1234')
})

test('a PDF is read, and a broken one gets a clear message', async () => {
  const response = await upload('offer.pdf', minimalPdf('Transfer 900 USD to Bob'))
  expect(response.status).toBe(202)
  expect(await response.json()).toMatchObject({ subject: 'offer.pdf', body: expect.stringContaining('Transfer 900 USD to Bob') })
  const broken = await upload('broken.pdf', 'not a pdf')
  expect(broken.status).toBe(422)
  expect(await broken.json()).toMatchObject({ error: { code: 'unreadable_input', message: expect.stringContaining('could not be read') } })
})

test('bad input is rejected with a reason and stores nothing', async () => {
  const statuses = await Promise.all([
    paste('{"text":"   "}'), paste('{"nope":1}'), paste('{broken'), upload('virus.exe', 'MZ'), upload('empty.txt', ''),
    upload('binary.txt', new Uint8Array([1, 0, 2])), upload('big.txt', new Uint8Array(6 * 1024 * 1024).fill(97)),
    fetch(`${base}/emails/missing`), fetch(`${base}/emails/missing/reprocess`, { method: 'POST' }), fetch(`${base}/unknown`),
  ].map(async (request) => (await request).status))
  expect(statuses).toEqual([422, 400, 400, 422, 422, 422, 413, 404, 404, 404])
  expect(repository.isEmpty()).toBe(true)
})

test('reprocessing replaces the result', async () => {
  const { id } = (await (await paste('{"text":"Wire $5,000 to account ending 7777"}')).json()) as EmailSummary
  await pipeline.idle()
  const before = await get<EmailDetail>(`/emails/${id}`)
  expect((await fetch(`${base}/emails/${id}/reprocess`, { method: 'POST' })).status).toBe(202)
  await pipeline.idle()
  expect((await get<EmailDetail>(`/emails/${id}`)).graph.nodes).toHaveLength(before.graph.nodes.length)
})

function minimalPdf(text: string): string {
  const stream = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  return `%PDF-1.4\n${objects.map((o, i) => `${i + 1} 0 obj\n${o}\nendobj\n`).join('')}trailer\n<< /Root 1 0 R /Size 6 >>\n%%EOF`
}
