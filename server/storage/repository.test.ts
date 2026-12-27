import { beforeEach, expect, test } from 'vitest'
import type { Extraction, RawEmail, StageRun } from '../../shared/schema.ts'
import { seedMailbox } from '../ingestion/seed.ts'
import { openDatabase } from './db.ts'
import { amountValue, entityKey } from './entityKey.ts'
import { EmailRepository, type FinalAssessment } from './repository.ts'

const run: StageRun = { engine: 'llm', model: 'test', attempts: 1, durationMs: 1, error: null }
const email: RawEmail = { from: 'A@x.com', to: ['b@y.com'], date: '2026-01-02T00:00:00Z', subject: 's', body: 'b', attachments: [] }
const extraction = { sender: 'a@x.com', summary: 'first' } as Extraction
const result = (over: Partial<FinalAssessment> = {}): FinalAssessment => ({
  category: 'routine', level: 'low', agentLevel: 'low', rationale: 'r', tags: ['t'], signals: [],
  entities: [{ name: 'Meridian Corp', type: 'organization' }, { name: 'Ann', type: 'person' }],
  relationships: [{ source: 'Ann', type: 'employed_by', target: 'Meridian Corp', evidence: 'e' }],
  ...over,
})

let repository: EmailRepository
beforeEach(() => { repository = new EmailRepository(openDatabase(':memory:')) })

test('seeds ten emails once, and queues them oldest first', () => {
  seedMailbox(repository)
  seedMailbox(repository)
  expect(repository.list()).toHaveLength(10)
  expect(repository.unfinishedIds().slice(0, 2)).toEqual(['E009', 'E001'])
})

test('one entity connects two emails and carries the highest risk', () => {
  const [a, b] = [repository.insert(email), repository.insert(email)]
  repository.saveAssessment(a, result(), run)
  repository.saveAssessment(b, result({ level: 'high', entities: [{ name: 'meridian', type: 'organization' }], relationships: [] }), run)
  const node = repository.graph().nodes.find((n) => n.type === 'organization')
  expect(node).toMatchObject({ name: 'Meridian Corp', level: 'high' })
  expect(node?.emailIds.toSorted()).toEqual([a, b].toSorted())
  expect(repository.graph(b).edges).toEqual([])
})

test('saving again replaces entities and relationships instead of adding to them', () => {
  const id = repository.insert(email)
  repository.saveAssessment(id, result(), run)
  repository.saveAssessment(id, result(), run)
  expect(repository.detail(id)?.graph).toMatchObject({ nodes: { length: 2 }, edges: { length: 1 } })
})

test('a failed save rolls back and keeps the previous result', () => {
  const id = repository.insert(email)
  repository.saveAssessment(id, result(), run)
  const broken = result({ level: 'high', entities: [{ name: null as unknown as string, type: 'person' }] })
  expect(() => repository.saveAssessment(id, broken, run)).toThrow()
  expect(repository.detail(id)?.level).toBe('low')
  expect(repository.graph(id).nodes).toHaveLength(2)
})

test('sender history holds earlier emails only', () => {
  const old = repository.insert(email)
  const recent = repository.insert({ ...email, date: '2026-02-02T00:00:00Z' })
  repository.saveExtraction(old, extraction, run)
  repository.saveExtraction(recent, { ...extraction, summary: 'second' }, run)
  expect(repository.senderHistory(repository.get(recent)!).map((x) => x.summary)).toEqual(['first'])
  expect(repository.senderHistory(repository.get(old)!)).toEqual([])
})

test('entity keys merge spellings of one thing and keep different things apart', () => {
  expect(entityKey('organization', 'Northgate Suppliers Inc.')).toBe(entityKey('organization', 'northgate-suppliers'))
  expect(entityKey('amount', '$47,300.00')).toBe(entityKey('amount', '$47,300'))
  expect(entityKey('account', 'account ending 9902')).toBe('9902')
  expect(entityKey('organization', 'Arclne')).not.toBe(entityKey('organization', 'Arcline'))
  expect(amountValue('$1.2M ARR')).toBe(1_200_000)
  expect(amountValue('nothing')).toBeNull()
})
