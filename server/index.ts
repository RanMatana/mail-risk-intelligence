import { fileURLToPath } from 'node:url'
import { LlmClient } from './agents/llm.ts'
import { createApp } from './api/app.ts'
import { config } from './config.ts'
import { seedMailbox } from './ingestion/seed.ts'
import { Pipeline } from './pipeline/pipeline.ts'
import { openDatabase } from './storage/db.ts'
import { EmailRepository } from './storage/repository.ts'

const repository = new EmailRepository(openDatabase(config.dbPath))
const llm = new LlmClient(config.llm)
const pipeline = new Pipeline(repository, llm, config.orgDomains)
const app = createApp({ repository, pipeline, llm, webDir: fileURLToPath(new URL('../dist', import.meta.url)) })

// There are no user accounts, so the server only listens on this machine.
app.listen(config.port, '127.0.0.1', async (error) => {
  if (error) throw error
  console.log(`Mail Risk Intelligence: http://localhost:${config.port}`)
  if (!(await llm.isAvailable())) {
    console.warn(`Model ${llm.model} is not available at ${config.llm.baseUrl}. Emails will use the rule-based fallback.`)
  }
  seedMailbox(repository)
  pipeline.resume()
})
