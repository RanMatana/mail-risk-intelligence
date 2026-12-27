import { runExtractionAgent, shortenedSignal } from '../agents/extractionAgent.ts'
import { sourceText } from '../agents/facts.ts'
import type { LlmClient } from '../agents/llm.ts'
import { runRiskAgent } from '../agents/riskAgent.ts'
import { detectSignals } from '../agents/signals.ts'
import type { EmailRepository } from '../storage/repository.ts'

/**
 * Processes emails one at a time: a local model gains nothing from parallel calls, and order matters
 * because an email is compared with the sender's earlier ones.
 */
export class Pipeline {
  private readonly repository: EmailRepository
  private readonly llm: LlmClient
  private readonly orgDomains: string[]
  private readonly queue: string[] = []
  private worker: Promise<void> | null = null

  constructor(repository: EmailRepository, llm: LlmClient, orgDomains: string[]) {
    this.repository = repository
    this.llm = llm
    this.orgDomains = orgDomains
  }

  /** Picks up whatever a previous run left unfinished. */
  resume(): void {
    for (const id of this.repository.unfinishedIds()) this.enqueue(id)
  }

  enqueue(id: string): void {
    if (this.queue.includes(id)) return
    this.repository.setStatus(id, 'queued')
    this.queue.push(id)
    this.worker ??= this.drain()
  }

  /** Resolves when the queue is empty. */
  async idle(): Promise<void> {
    await this.worker
  }

  private async drain(): Promise<void> {
    for (let id = this.queue[0]; id; id = this.queue[0]) {
      try {
        await this.process(id)
      } catch (error) {
        console.error(`Processing ${id} failed`, error)
        this.repository.setStatus(id, 'failed', 'Processing stopped because of an internal error.')
      }
      this.queue.shift()
    }
    this.worker = null
  }

  private async process(id: string): Promise<void> {
    const email = this.repository.get(id)
    if (!email) return

    this.repository.setStatus(id, 'extracting')
    const extraction = await runExtractionAgent(this.llm, email)
    this.repository.saveExtraction(id, extraction.data, extraction.run)

    this.repository.setStatus(id, 'assessing')
    const signals = detectSignals(extraction.data, sourceText(email), this.repository.senderHistory(email), this.orgDomains)
    const shortened = shortenedSignal(email, extraction.data)
    if (shortened) signals.push(shortened)
    const risk = await runRiskAgent(this.llm, { extraction: extraction.data, signals, orgDomains: this.orgDomains })
    this.repository.saveAssessment(id, risk.data, risk.run)
  }
}
