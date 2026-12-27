import PostalMime from 'postal-mime'
import { extractText, getDocumentProxy } from 'unpdf'
import type { Attachment, RawEmail } from '../../shared/schema.ts'

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
export const MAX_TEXT_CHARS = 200_000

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
  const body = (mail.text?.trim() || htmlToText(mail.html ?? '')).slice(0, MAX_TEXT_CHARS)
  const attachments = await Promise.all((mail.attachments ?? []).map((a) =>
    readAttachment(a.filename ?? 'attachment', typeof a.content === 'string' ? new TextEncoder().encode(a.content) : new Uint8Array(a.content))))
  if (!body && !attachments.some((a) => a.text)) throw new IngestionError('No readable text was found in this email.')
  const date = new Date(mail.date ?? '')
  return {
    from: mail.from?.address?.toLowerCase() || null,
    to: [...(mail.to ?? []), ...(mail.cc ?? [])].flatMap((a) => (a.address ? [a.address.toLowerCase()] : [])),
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
    // pdf.js takes ownership of the buffer it is given, so it gets a copy.
    ;({ text } = await extractText(await getDocumentProxy(bytes.slice()), { mergePages: true }))
  } catch {
    throw new IngestionError('This PDF could not be read. It may be damaged or password protected.')
  }
  if (!text.trim()) throw new IngestionError('This PDF has no text layer. Scanned documents are not supported.')
  return text
}

function decodeText(bytes: Uint8Array): string {
  if (bytes.includes(0)) throw new IngestionError('This file is not plain text.')
  return new TextDecoder().decode(bytes)
}

const htmlToText = (html: string) =>
  html
    .replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim()
