import { z } from 'zod'
import type { StageRun } from '../../shared/schema.ts'
import type { LlmConfig } from '../config.ts'

const MAX_ATTEMPTS = 3
const MAX_RATE_LIMIT_WAIT_MS = 60_000

export interface StructuredRequest<T> {
  name: string
  schema: z.ZodType<T>
  system: string
  user: string
}

export interface StructuredResult<T> {
  data: T
  run: StageRun
}

/** Raised when the model gave no usable answer. `run` says what was tried. */
export class LlmError extends Error {
  readonly run: StageRun
  constructor(message: string, run: StageRun) {
    super(message)
    this.run = run
  }
}

/** Client for any OpenAI-compatible endpoint (Ollama, Groq, ...). */
export class LlmClient {
  private readonly config: LlmConfig

  constructor(config: LlmConfig) {
    this.config = config
  }

  get model(): string {
    return this.config.model
  }

  get isLocal(): boolean {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(this.config.baseUrl).hostname)
  }

  /** True when the endpoint answers and has the configured model. */
  async isAvailable(): Promise<boolean> {
    try {
      const response = await fetch(`${this.config.baseUrl}/models`, { headers: this.headers(), signal: AbortSignal.timeout(3000) })
      const body = (await response.json()) as { data?: { id: string }[] }
      return response.ok && (body.data ?? []).some((m) => m.id === this.config.model)
    } catch {
      return false
    }
  }

  /**
   * Returns an answer that matches the schema or throws LlmError. An invalid answer goes back to the
   * model once with the reason. A timeout is not retried: a second one would only block the queue.
   */
  async structured<T>({ name, schema, system, user }: StructuredRequest<T>): Promise<StructuredResult<T>> {
    const started = Date.now()
    const messages = [{ role: 'system', content: system }, { role: 'user', content: user }]
    let repaired = false
    let attempts = 0
    let failure = ''

    while (attempts < MAX_ATTEMPTS) {
      attempts++
      let response: Response
      let content: string
      try {
        response = await fetch(`${this.config.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: this.headers(),
          signal: AbortSignal.timeout(this.config.timeoutMs),
          body: JSON.stringify({
            model: this.config.model,
            messages,
            temperature: 0,
            response_format: { type: 'json_schema', json_schema: { name, strict: true, schema: jsonSchema(schema) } },
          }),
        })
        content = await response.text()
      } catch (error) {
        failure = (error as Error).name === 'TimeoutError'
          ? `Model did not answer within ${this.config.timeoutMs / 1000}s`
          : 'Model is not reachable'
        break
      }

      if (response.status === 429 || response.status >= 500) {
        failure = `Model returned HTTP ${response.status}`
        const wait = Number(response.headers.get('retry-after') ?? 1) * 1000
        if (attempts === MAX_ATTEMPTS || !(wait <= MAX_RATE_LIMIT_WAIT_MS)) break
        await new Promise((resolve) => setTimeout(resolve, wait))
        continue
      }
      if (!response.ok) {
        failure = `Model returned HTTP ${response.status}`
        break
      }

      const answer = readAnswer(content)
      const parsed = parseAnswer(answer, schema)
      if (parsed.ok) {
        return {
          data: parsed.data,
          run: { engine: 'llm', model: this.config.model, attempts, durationMs: Date.now() - started, error: null },
        }
      }
      failure = 'Model returned an invalid answer'
      if (repaired) break
      repaired = true
      messages.push(
        { role: 'assistant', content: answer.slice(0, 4000) },
        { role: 'user', content: `That answer is invalid: ${parsed.reason}. Return only corrected JSON.` },
      )
    }
    throw new LlmError(failure, { engine: 'rules', model: null, attempts, durationMs: Date.now() - started, error: failure })
  }

  private headers(): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      ...(this.config.apiKey ? { Authorization: `Bearer ${this.config.apiKey}` } : {}),
    }
  }
}

function jsonSchema(schema: z.ZodType): unknown {
  const { $schema: _, ...rest } = z.toJSONSchema(schema)
  return rest
}

function readAnswer(body: string): string {
  try {
    return String(JSON.parse(body).choices[0].message.content ?? '')
  } catch {
    return ''
  }
}

function parseAnswer<T>(answer: string, schema: z.ZodType<T>): { ok: true; data: T } | { ok: false; reason: string } {
  try {
    const result = schema.safeParse(JSON.parse(answer))
    return result.success ? { ok: true, data: result.data } : { ok: false, reason: z.prettifyError(result.error).slice(0, 1000) }
  } catch {
    return { ok: false, reason: 'it is not JSON' }
  }
}
