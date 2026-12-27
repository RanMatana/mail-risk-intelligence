import { existsSync } from 'node:fs'
import { join } from 'node:path'
import express, { type ErrorRequestHandler, type Express } from 'express'
import { z } from 'zod'
import type { ApiError, EmailDetail, EmailSummary, Graph, Health, RawEmail } from '../../shared/schema.ts'
import type { LlmClient } from '../agents/llm.ts'
import { IngestionError, MAX_UPLOAD_BYTES, parsePastedText, parseUpload } from '../ingestion/parse.ts'
import type { Pipeline } from '../pipeline/pipeline.ts'
import type { EmailRepository } from '../storage/repository.ts'

interface Dependencies {
  repository: EmailRepository
  pipeline: Pipeline
  llm: LlmClient
  /** Folder with the built UI. Skipped when it does not exist, as in development. */
  webDir?: string
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1']
const pasteBody = z.object({ text: z.string() })

const fail = (code: string, message: string): ApiError => ({ error: { code, message } })
const NOT_FOUND = fail('not_found', 'This email does not exist.')
const FORBIDDEN = fail('forbidden', 'This request did not come from the app.')

export function createApp({ repository, pipeline, llm, webDir }: Dependencies): Express {
  const app = express()
  app.disable('x-powered-by')
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    })
    next()
  })

  // Without accounts, the browser is the way in for other websites. A foreign Host means a domain that was pointed
  // at this machine (DNS rebinding), and Sec-Fetch-Site tells when another site sent the request.
  app.use((req, res, next) => {
    const site = req.get('sec-fetch-site')
    const fromElsewhere = req.path.startsWith('/api') && site !== undefined && site !== 'same-origin' && site !== 'none'
    if (LOCAL_HOSTS.includes(req.hostname) && !fromElsewhere) next()
    else res.status(403).json(FORBIDDEN)
  })

  const accept = (email: RawEmail): EmailSummary => {
    const id = repository.insert(email)
    pipeline.enqueue(id)
    return repository.detail(id)!
  }

  app.get('/api/health', async (_req, res) => {
    const health: Health = { llm: { model: llm.model, local: llm.isLocal, available: await llm.isAvailable() } }
    res.json(health)
  })

  app.get('/api/emails', (_req, res) => {
    const emails: EmailSummary[] = repository.list()
    res.json(emails)
  })

  app.get('/api/emails/:id', (req, res) => {
    const email: EmailDetail | null = repository.detail(req.params.id)
    if (email) res.json(email)
    else res.status(404).json(NOT_FOUND)
  })

  app.post('/api/emails', express.json({ limit: '1mb' }), async (req, res) => {
    const body = pasteBody.safeParse(req.body)
    if (!body.success) {
      res.status(400).json(fail('invalid_request', 'Send JSON with a "text" field.'))
      return
    }
    res.status(202).json(accept(await parsePastedText(body.data.text)))
  })

  // The file is the request body and its name is a header, so no multipart parser is needed.
  app.post('/api/emails/upload', express.raw({ type: 'application/octet-stream', limit: MAX_UPLOAD_BYTES }), async (req, res) => {
    const filename = decodeFilename(req.get('x-filename'))
    if (!filename || !Buffer.isBuffer(req.body)) {
      res.status(400).json(fail('invalid_request', 'Send the file as application/octet-stream with an X-Filename header.'))
      return
    }
    res.status(202).json(accept(await parseUpload(filename, new Uint8Array(req.body))))
  })

  app.post('/api/emails/:id/reprocess', (req, res) => {
    if (!repository.get(req.params.id)) {
      res.status(404).json(NOT_FOUND)
      return
    }
    pipeline.enqueue(req.params.id)
    res.status(202).json(repository.detail(req.params.id))
  })

  app.get('/api/graph', (_req, res) => {
    const graph: Graph = repository.graph()
    res.json(graph)
  })

  app.use('/api', (_req, res) => {
    res.status(404).json(fail('not_found', 'Unknown endpoint.'))
  })

  if (webDir && existsSync(webDir)) {
    app.use(express.static(webDir))
    app.use((_req, res) => { res.sendFile(join(webDir, 'index.html')) })
  }

  const onError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof IngestionError) {
      res.status(422).json(fail('unreadable_input', error.message))
    } else if (error?.type === 'entity.too.large') {
      res.status(413).json(fail('too_large', 'This is too large. The limit is 5 MB for a file and 1 MB for text.'))
    } else if (error?.type === 'entity.parse.failed') {
      res.status(400).json(fail('invalid_request', 'The request is not valid JSON.'))
    } else {
      console.error(error)
      res.status(500).json(fail('internal', 'Something went wrong on the server.'))
    }
  }
  app.use(onError)
  return app
}

function decodeFilename(header: string | undefined): string | null {
  try {
    return header ? decodeURIComponent(header).slice(0, 255) : null
  } catch {
    return null
  }
}
