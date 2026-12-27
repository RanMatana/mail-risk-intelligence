import { LlmClient } from '../agents/llm.ts'
import { config } from '../config.ts'
import { seedMailbox } from '../ingestion/seed.ts'
import { Pipeline } from '../pipeline/pipeline.ts'
import { openDatabase } from '../storage/db.ts'
import { EmailRepository } from '../storage/repository.ts'
import { heldOut, seedExpectations } from './cases.ts'

// Runs the real pipeline with the configured model on an empty in-memory mailbox: npm run eval [-- --verbose] [ids]
const verbose = process.argv.includes('--verbose')
const only = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
const repository = new EmailRepository(openDatabase(':memory:'))
const llm = new LlmClient(config.llm)
const pipeline = new Pipeline(repository, llm, config.orgDomains)

seedMailbox(repository)
for (const { id, email } of heldOut) repository.insert(email, id)
const all = { ...seedExpectations, ...Object.fromEntries(heldOut.map((c) => [c.id, c.accept])) }
const expected = Object.fromEntries(Object.entries(all).filter(([id]) => !only.length || only.includes(id)))

console.log(`Model: ${llm.model} (${(await llm.isAvailable()) ? 'available' : 'not available, using rules'})\n`)
let passed = 0
// Oldest first, as in the app, so sender history is there. Each result prints as soon as it is ready.
for (const id of repository.unfinishedIds()) {
  const accept = expected[id]
  if (!accept) continue
  pipeline.enqueue(id)
  await pipeline.idle()
  const email = repository.detail(id)!
  const { category, level, agentLevel, rationale, tags, run } = email.assessment!
  const ok = accept.includes(level)
  if (ok) passed++
  const seconds = ((email.extraction!.run.durationMs + run.durationMs) / 1000).toFixed(0)
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id.padEnd(20)} ${level.padEnd(7)} agent=${agentLevel.padEnd(7)} ${category.padEnd(20)} want=${accept.join('|')}  ${run.engine} ${seconds}s`)
  if (verbose || !ok) console.log(`     ${rationale}`)
  if (verbose) {
    const names = new Map(email.graph.nodes.map((n) => [n.id, n.name]))
    console.log(`     tags: ${tags.join(', ')}\n     mentions: ${email.extraction!.data.mentions.map((m) => m.name).join(', ')}`)
    for (const e of email.graph.edges) console.log(`     ${names.get(e.source)} -${e.type}-> ${names.get(e.target)}`)
  }
}
console.log(`\n${passed} of ${Object.keys(expected).length} levels accepted`)
