import { randomUUID } from 'node:crypto'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import type {
  Assessment, EmailDetail, EmailStatus, EmailSummary, EntityType, Extraction, Graph, RawEmail, RiskCategory, RiskLevel, Signal, StageRun,
} from '../../shared/schema.ts'
import { maxLevel } from '../../shared/schema.ts'
import { entityKey } from './entityKey.ts'

type Row = Record<string, string | null>

export interface StoredEmail extends RawEmail {
  id: string
}

export interface FinalAssessment extends Assessment {
  agentLevel: RiskLevel
  signals: Signal[]
}

export class EmailRepository {
  private readonly db: DatabaseSync

  constructor(db: DatabaseSync) {
    this.db = db
  }

  insert(email: RawEmail, id: string = randomUUID(), receivedAt: string = new Date().toISOString()): string {
    this.run(
      `INSERT INTO emails (id, from_address, to_json, sent_at, subject, body, attachments_json, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?)`,
      id, email.from?.toLowerCase() ?? null, JSON.stringify(email.to), email.date, email.subject, email.body,
      JSON.stringify(email.attachments), receivedAt,
    )
    return id
  }

  isEmpty(): boolean {
    return this.all('SELECT id FROM emails LIMIT 1').length === 0
  }

  get(id: string): StoredEmail | null {
    const row = this.all('SELECT * FROM emails WHERE id = ?', id)[0]
    return row ? toEmail(row) : null
  }

  setStatus(id: string, status: EmailStatus, error: string | null = null): void {
    this.run('UPDATE emails SET status = ?, error = ? WHERE id = ?', status, error, id)
  }

  /** Emails still waiting for a result, oldest first so sender history exists when it is needed. */
  unfinishedIds(): string[] {
    return this.all(
      `SELECT id FROM emails WHERE status IN ('queued', 'extracting', 'assessing') ORDER BY created_at, rowid`,
    ).map((row) => row.id!)
  }

  saveExtraction(emailId: string, data: Extraction, run: StageRun): void {
    this.run(
      'INSERT OR REPLACE INTO extractions (email_id, data_json, run_json) VALUES (?, ?, ?)',
      emailId, JSON.stringify(data), JSON.stringify(run),
    )
  }

  /**
   * What was extracted from earlier emails of the same sender, oldest first. "Earlier" means received earlier: the
   * Date header is written by the sender, who could backdate it to escape the comparison. High-risk email is left
   * out, or a fraudster's second message would find the new account already known.
   */
  senderHistory(email: StoredEmail): Extraction[] {
    if (!email.from) return []
    return this.all(
      `SELECT x.data_json FROM extractions x JOIN emails e ON e.id = x.email_id
       LEFT JOIN assessments a ON a.email_id = e.id
       WHERE e.from_address = ? AND COALESCE(a.level, 'none') <> 'high'
         AND (e.created_at, e.rowid) < (SELECT created_at, rowid FROM emails WHERE id = ?)
       ORDER BY e.created_at, e.rowid`,
      email.from.toLowerCase(), email.id,
    ).map((row) => JSON.parse(row.data_json!) as Extraction)
  }

  /** Replaces the assessment, entities and relationships of one email, all or nothing. */
  saveAssessment(emailId: string, result: FinalAssessment, run: StageRun): void {
    this.transaction(() => {
      this.run('DELETE FROM entity_mentions WHERE email_id = ?', emailId)
      this.run('DELETE FROM relationships WHERE email_id = ?', emailId)
      this.run(
        `INSERT OR REPLACE INTO assessments (email_id, category, level, agent_level, rationale, tags_json, signals_json, run_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        emailId, result.category, result.level, result.agentLevel, result.rationale, JSON.stringify(result.tags),
        JSON.stringify(result.signals), JSON.stringify(run),
      )
      const ids = new Map<string, string>()
      for (const entity of result.entities) {
        const id = this.upsertEntity(entity.type, entity.name)
        ids.set(entity.name, id)
        this.run('INSERT OR IGNORE INTO entity_mentions (email_id, entity_id) VALUES (?, ?)', emailId, id)
      }
      for (const { source, type, target, evidence } of result.relationships) {
        const sourceId = ids.get(source)
        const targetId = ids.get(target)
        if (!sourceId || !targetId || sourceId === targetId) continue
        this.run(
          'INSERT INTO relationships (id, email_id, source_id, type, target_id, evidence) VALUES (?, ?, ?, ?, ?, ?)',
          randomUUID(), emailId, sourceId, type, targetId, evidence,
        )
      }
      this.setStatus(emailId, 'done')
    })
  }

  list(): EmailSummary[] {
    return this.all(`${SUMMARY_QUERY} ORDER BY COALESCE(e.sent_at, e.created_at) DESC`).map(toSummary)
  }

  detail(id: string): EmailDetail | null {
    const row = this.all(`${SUMMARY_QUERY} WHERE e.id = ?`, id)[0]
    if (!row) return null
    return {
      ...toSummary(row),
      to: JSON.parse(row.to_json!),
      body: row.body!,
      attachments: JSON.parse(row.attachments_json!),
      error: row.error ?? null,
      extraction: row.data_json ? { data: JSON.parse(row.data_json), run: JSON.parse(row.extraction_run!) } : null,
      assessment: row.level
        ? {
            category: row.category as RiskCategory,
            level: row.level as RiskLevel,
            agentLevel: row.agent_level as RiskLevel,
            rationale: row.rationale!,
            tags: JSON.parse(row.tags_json!),
            signals: JSON.parse(row.signals_json!),
            run: JSON.parse(row.assessment_run!),
          }
        : null,
      graph: this.graph(id),
    }
  }

  /** Graph of one email, or of the whole mailbox. */
  graph(emailId: string | null = null): Graph {
    const nodes: Graph['nodes'] = []
    const mentions = this.all(
      `SELECT n.id, n.type, n.name, m.email_id, a.level FROM entity_mentions m
       JOIN entities n ON n.id = m.entity_id JOIN assessments a ON a.email_id = m.email_id
       WHERE ? IS NULL OR m.email_id = ? ORDER BY n.id`,
      emailId, emailId,
    )
    for (const row of mentions) {
      const last = nodes.at(-1)
      if (last && last.id === row.id) {
        last.emailIds.push(row.email_id!)
        last.level = maxLevel(last.level, row.level as RiskLevel)
      } else {
        nodes.push({
          id: row.id!, type: row.type as EntityType, name: row.name!, emailIds: [row.email_id!], level: row.level as RiskLevel,
        })
      }
    }
    const edges = this.all('SELECT * FROM relationships WHERE ? IS NULL OR email_id = ?', emailId, emailId).map((row) => ({
      id: row.id!, source: row.source_id!, target: row.target_id!, type: row.type!, evidence: row.evidence!, emailId: row.email_id!,
    }))
    return { nodes, edges }
  }

  private upsertEntity(type: EntityType, name: string): string {
    const key = entityKey(type, name)
    this.run('INSERT OR IGNORE INTO entities (id, type, key, name) VALUES (?, ?, ?, ?)', randomUUID(), type, key, name)
    return this.all('SELECT id FROM entities WHERE type = ? AND key = ?', type, key)[0]!.id!
  }

  private all(sql: string, ...params: SQLInputValue[]): Row[] {
    return this.db.prepare(sql).all(...params) as Row[]
  }

  private run(sql: string, ...params: SQLInputValue[]): void {
    this.db.prepare(sql).run(...params)
  }

  private transaction(work: () => void): void {
    this.db.exec('BEGIN')
    try {
      work()
      this.db.exec('COMMIT')
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
}

const SUMMARY_QUERY = `
  SELECT e.*, x.data_json, x.run_json AS extraction_run, a.category, a.level, a.agent_level, a.rationale, a.tags_json,
         a.signals_json, a.run_json AS assessment_run
  FROM emails e
  LEFT JOIN extractions x ON x.email_id = e.id
  LEFT JOIN assessments a ON a.email_id = e.id`

function toEmail(row: Row): StoredEmail {
  return {
    id: row.id!, from: row.from_address ?? null, to: JSON.parse(row.to_json!), date: row.sent_at ?? null,
    subject: row.subject ?? null, body: row.body!, attachments: JSON.parse(row.attachments_json!),
  }
}

function toSummary(row: Row): EmailSummary {
  const runs = [row.extraction_run, row.assessment_run].flatMap((run) => (run ? [JSON.parse(run) as StageRun] : []))
  const data = row.data_json ? (JSON.parse(row.data_json) as Extraction) : null
  return {
    id: row.id!,
    from: row.from_address ?? data?.sender ?? null,
    subject: row.subject ?? data?.subject ?? null,
    date: row.sent_at ?? null,
    receivedAt: row.created_at!,
    status: row.status as EmailStatus,
    level: (row.level as RiskLevel | null) ?? null,
    category: (row.category as RiskCategory | null) ?? null,
    tags: row.tags_json ? JSON.parse(row.tags_json) : [],
    degraded: runs.some((run) => run.engine === 'rules'),
  }
}
