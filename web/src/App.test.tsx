// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { EmailDetail, EmailSummary, Graph, Health } from '../../shared/schema.ts'
import { App } from './App.tsx'

const run = { engine: 'llm' as const, model: 'm', attempts: 1, durationMs: 1, error: null }
const graph: Graph = {
  nodes: [
    { id: 'n1', type: 'person', name: 'ceo@arclne-corp.com', emailIds: ['E1'], level: 'high' },
    { id: 'n2', type: 'amount', name: '$184,500', emailIds: ['E1'], level: 'high' },
  ],
  edges: [{ id: 'r1', source: 'n1', target: 'n2', type: 'requests_transfer_of', evidence: '', emailId: 'E1' }],
}
const email = (over: Partial<EmailDetail>): EmailDetail => ({
  id: 'E1', from: 'ceo@arclne-corp.com', to: ['finance@arcline.com'], subject: 'Urgent wire', date: '2026-06-02T08:00:00Z',
  receivedAt: '2026-06-02T08:00:00Z', status: 'done', level: 'high', category: 'payment_fraud', tags: ['urgency'], degraded: false,
  body: 'Wire $184,500 today. <img src=x onerror=alert(1)>', attachments: [], error: null,
  extraction: {
    run,
    data: {
      sender: null, recipients: [], date: null, subject: null, summary: 'A wire is requested.', requests: ['Wire the money'],
      amounts: [{ text: '$184,500', context: '' }], dates: [], accounts: [], links: ['http://evil.test/login'], mentions: [], attachments: [], quotes: [],
    },
  },
  assessment: {
    level: 'high', category: 'payment_fraud', agentLevel: 'medium', rationale: 'The sender pretends to be the CEO.', tags: ['urgency'], run,
    signals: [{ code: 'lookalike_sender', tag: 'spoofed-sender', floor: 'high', detail: 'd', evidence: { kind: 'lookalike', expected: 'arcline.com', actual: 'arclne-corp.com' } }],
  },
  graph, ...over,
})
const calm = email({ id: 'E2', from: 'hr@arcline.com', subject: 'Holidays', level: 'none', category: 'routine', tags: [], assessment: null, extraction: null, graph: { nodes: [], edges: [] } })
const health: Health = { llm: { model: 'test-model', local: true, available: true } }

let mailbox: EmailDetail[]
let failing: boolean
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

beforeEach(() => {
  mailbox = [calm, email({})]
  failing = false
  location.hash = ''
  window.matchMedia = vi.fn().mockReturnValue({ matches: false })
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new Event('close')) }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (failing) throw new TypeError('Failed to fetch')
    if (url === '/api/health') return json(health)
    if (url === '/api/graph') return json(graph)
    if (url === '/api/emails' && init?.method === 'POST') {
      const { text } = JSON.parse(String(init.body)) as { text: string }
      if (text === 'bad') return json({ error: { code: 'unreadable_input', message: 'There is no email in this text.' } }, 422)
      const added = email({ id: 'E3', subject: text, status: 'queued', level: null, category: null, assessment: null, extraction: null })
      mailbox = [added, ...mailbox]
      return json(added, 202)
    }
    if (url === '/api/emails') return json(mailbox satisfies EmailSummary[])
    const found = mailbox.find((e) => url === `/api/emails/${e.id}`)
    return found ? json(found) : json({ error: { code: 'not_found', message: 'This email does not exist.' } }, 404)
  }))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('opens the riskiest email first and shows the proof and the raised level', async () => {
  render(<App />)
  expect(await screen.findByText('The sender pretends to be the CEO.')).toBeTruthy()
  expect(screen.getByText('High risk: payment fraud')).toBeTruthy()
  expect(screen.getByLabelText('arclne-corp.com').textContent).toBe('arclne-corp.com')
  expect(screen.getByText(/The AI rated this medium/)).toBeTruthy()
})

test('content of an email stays text: no markup is created and no link can be clicked', async () => {
  const { container } = render(<App />)
  await screen.findByText('The sender pretends to be the CEO.')
  expect(container.querySelector('img[src="x"]')).toBeNull()
  expect(screen.getByText('http://evil.test/login').closest('a')).toBeNull()
})

test('search narrows the list and can be cleared', async () => {
  const user = userEvent.setup()
  render(<App />)
  const list = within(await screen.findByRole('region', { name: 'Emails' }))
  await user.type(list.getByRole('searchbox'), 'holi')
  expect(list.queryByText('Urgent wire')).toBeNull()
  await user.type(list.getByRole('searchbox'), 'xyz')
  await user.click(list.getByRole('button', { name: 'Clear search' }))
  expect(list.getByText('Urgent wire')).toBeTruthy()
})

test('adding an email shows the server’s complaint, then opens the new email', async () => {
  const user = userEvent.setup()
  render(<App />)
  await user.click(await screen.findByRole('button', { name: 'Add email' }))
  await user.click(screen.getByRole('button', { name: 'Analyze email' }))
  expect(screen.getByRole('alert').textContent).toContain('Paste an email')
  const box = screen.getByLabelText('Paste the email text')
  await user.type(box, 'bad')
  await user.click(screen.getByRole('button', { name: 'Analyze email' }))
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('There is no email'))
  await user.clear(box)
  await user.type(box, 'Hello')
  await user.click(screen.getByRole('button', { name: 'Analyze email' }))
  expect(await screen.findByRole('heading', { name: 'Hello' })).toBeTruthy()
  expect(location.hash).toBe('#/mail/E3')
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('a stopped server and a missing email are explained', async () => {
  location.hash = '#/mail/nope'
  const view = render(<App />)
  expect(await screen.findByText('This email does not exist.')).toBeTruthy()
  view.unmount()
  failing = true
  render(<App />)
  expect((await screen.findByRole('alert')).textContent).toContain('The server is not responding')
})

test('the map explains a selected entity', async () => {
  location.hash = '#/connections/n1'
  render(<App />)
  const side = within(await screen.findByRole('complementary', { name: 'Details' }))
  expect(side.getByText('requests transfer of')).toBeTruthy()
  expect(side.getByRole('link', { name: /Urgent wire/ }).getAttribute('href')).toBe('#/mail/E1')
})
