import { readFileSync } from 'node:fs'
import { z } from 'zod'
import type { EmailRepository } from '../storage/repository.ts'

const seedFile = z.object({
  emails: z.array(
    z.object({
      id: z.string(),
      from: z.string(),
      to: z.array(z.string()),
      date: z.string(),
      subject: z.string(),
      body: z.string(),
      attachments: z.array(z.object({ filename: z.string(), extracted_text: z.string() })),
    }),
  ),
})

const SEED_URL = new URL('../../data-seed/mock_mailbox_data.json', import.meta.url)

/** Loads the sample mailbox on first run only. */
export function seedMailbox(repository: EmailRepository): void {
  if (!repository.isEmpty()) return
  const { emails } = seedFile.parse(JSON.parse(readFileSync(SEED_URL, 'utf8')))
  for (const { id, attachments, ...email } of emails) {
    repository.insert(
      { ...email, attachments: attachments.map((a) => ({ filename: a.filename, text: a.extracted_text })) },
      id,
      email.date, // an existing mailbox: these were received when they were sent
    )
  }
}
