import { Worker } from 'node:worker_threads'
import PostalMime from 'postal-mime'
import type { Attachment, RawEmail } from '../../shared/schema.ts'

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
export const MAX_TEXT_CHARS = 200_000
const MAX_HTML_CHARS = 1_000_000
const MAX_RECIPIENTS = 500
const PDF_TIMEOUT_MS = 10_000

/** Input the user can fix. The message is shown in the UI. */
export class IngestionError extends Error {}

const STARTS_WITH_HEADERS = /^\s*(from|to|subject|date|cc|sent|received|return-path|message-id|mime-version|delivered-to):\s*\S/i

export async function parsePastedText(text: string): Promise<RawEmail> {
  const trimmed = text.trim()
  if (!trimmed) throw new IngestionError('The text is empty.')
  if (trimmed.length > MAX_TEXT_CHARS) throw new IngestionError('The text is longer than 200,000 characters.')
  if (STARTS_WITH_HEADERS.test(trimmed)) return parseMime(trimmed)
  return { from: null, to: [], date: null, subject: null, body: trimmed, attachments: [] }
}

export async function parseUpload(filename: string, bytes: Uint8Array): Promise<RawEmail> {
  if (!bytes.length) throw new IngestionError('The file is empty.')
  switch (extensionOf(filename)) {
    case 'eml':
      return parseMime(bytes)
    case 'txt':
      return withTitle(await parsePastedText(decodeText(bytes)), filename)
    case 'pdf':
      return withTitle(await parsePastedText(await pdfText(bytes)), filename)
    default:
      throw new IngestionError('Only .txt, .pdf and .eml files are supported.')
  }
}

const withTitle = (email: RawEmail, filename: string): RawEmail => ({ ...email, subject: email.subject ?? filename })

const extensionOf = (filename: string) => /\.([a-z0-9]+)$/i.exec(filename)?.[1]?.toLowerCase() ?? ''

async function parseMime(source: string | Uint8Array): Promise<RawEmail> {
  const mail = await PostalMime.parse(source)
  // Mail programs show the HTML part, so that is the part to check. The plain part can say something else.
  const body = (htmlToText(mail.html ?? '') || mail.text?.trim() || '').slice(0, MAX_TEXT_CHARS)
  const attachments: Attachment[] = []
  for (const { filename, content } of mail.attachments ?? []) {
    attachments.push(await readAttachment(filename ?? 'attachment', typeof content === 'string' ? new TextEncoder().encode(content) : new Uint8Array(content)))
  }
  if (!body && !attachments.some((a) => a.text)) throw new IngestionError('No readable text was found in this email.')
  const date = new Date(mail.date ?? '')
  return {
    from: mail.from?.address?.toLowerCase() || null,
    to: [...(mail.to ?? []), ...(mail.cc ?? [])].flatMap((a) => (a.address ? [a.address.toLowerCase()] : [])).slice(0, MAX_RECIPIENTS),
    date: Number.isNaN(date.getTime()) ? null : date.toISOString(),
    subject: mail.subject?.trim() || null,
    body,
    attachments,
  }
}

/** An unreadable attachment stays listed with empty text. It must not block the email. */
async function readAttachment(filename: string, bytes: Uint8Array): Promise<Attachment> {
  try {
    const extension = extensionOf(filename)
    const text = extension === 'pdf' ? await pdfText(bytes) : extension === 'txt' || extension === 'csv' ? decodeText(bytes) : ''
    return { filename, text: text.trim().slice(0, MAX_TEXT_CHARS) }
  } catch {
    return { filename, text: '' }
  }
}

async function pdfText(bytes: Uint8Array): Promise<string> {
  let text: string
  try {
    text = await readPdf(bytes)
  } catch {
    throw new IngestionError('This PDF could not be read. It may be damaged or password protected.')
  }
  if (!text.trim()) throw new IngestionError('This PDF has no text layer. Scanned documents are not supported.')
  return text
}

/** A small PDF can unpack into gigabytes, so it is read in a thread that can be stopped. */
function readPdf(bytes: Uint8Array): Promise<string> {
  const worker = new Worker(new URL('./pdfWorker.ts', import.meta.url), { workerData: bytes, resourceLimits: { maxOldGenerationSizeMb: 256 } })
  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Reading the PDF took too long')), PDF_TIMEOUT_MS)
    worker.once('message', resolve).once('error', reject).once('exit', () => { clearTimeout(timer); reject(new Error('The PDF reader stopped')) })
  }).finally(() => worker.terminate())
}

function decodeText(bytes: Uint8Array): string {
  if (bytes.includes(0)) throw new IngestionError('This file is not plain text.')
  return new TextDecoder().decode(bytes)
}

/** Every pattern stops at the next "<", so a hostile document cannot make it slow. */
export const htmlToText = (html: string): string =>
  html.slice(0, MAX_HTML_CHARS)
    .replace(/<(style|script|head)\b(?:(?!<\1\b)[\s\S])*?<\/\1>/gi, ' ')
    .replace(/<a\b[^<>]*>/gi, (tag) => ` ${linkTarget(tag)} `)
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)\b[^<>]*>/gi, '\n')
    .replace(/<[^<>]+>/g, ' ')
    .replace(/&#(x[0-9a-f]{1,6}|\d{1,7});/gi, (_, code: string) => character(Number(code.replace(/^x/i, '0x'))))
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/[^\S\n]+/g, ' ').replace(/ ?\n[ \n]*/g, '\n').trim()

/** Where a link leads matters more than its text, so the address is kept. */
const linkTarget = (tag: string) => /\bhref\s*=\s*["']?\s*(https?:[^"'\s<>]+)/i.exec(tag)?.[1] ?? ''

const character = (code: number) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ')
