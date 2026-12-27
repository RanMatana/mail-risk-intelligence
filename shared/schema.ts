import { z } from 'zod'

// Contracts shared by the agents, the API and the UI.
// The two agent schemas are also sent to the model as JSON Schema, so every field is required
// (nullable instead of optional): strict structured output does not support optional fields.

export const RISK_LEVELS = ['none', 'low', 'medium', 'high'] as const
export const riskLevel = z.enum(RISK_LEVELS)
export type RiskLevel = z.infer<typeof riskLevel>

export const ENTITY_TYPES = ['person', 'mailbox', 'organization', 'amount', 'account', 'location'] as const
export const entityType = z.enum(ENTITY_TYPES)
export type EntityType = z.infer<typeof entityType>

// ---- Input ----

export const attachment = z.object({ filename: z.string(), text: z.string() })
export type Attachment = z.infer<typeof attachment>

export const rawEmail = z.object({
  from: z.string().nullable(),
  to: z.array(z.string()),
  date: z.string().nullable(),
  subject: z.string().nullable(),
  body: z.string(),
  attachments: z.array(attachment),
})
export type RawEmail = z.infer<typeof rawEmail>

// ---- Agent A: extraction ----

export const ACCOUNT_KINDS = ['bank_account', 'routing', 'invoice', 'reference'] as const

export const extraction = z.object({
  sender: z.string().nullable(),
  recipients: z.array(z.string()),
  date: z.string().nullable(),
  subject: z.string().nullable(),
  summary: z.string(),
  requests: z.array(z.string()),
  amounts: z.array(z.object({ text: z.string(), context: z.string() })),
  dates: z.array(z.object({ text: z.string(), context: z.string() })),
  accounts: z.array(z.object({ id: z.string(), kind: z.enum(ACCOUNT_KINDS), context: z.string() })),
  links: z.array(z.string()),
  mentions: z.array(z.object({ name: z.string(), type: z.enum(['person', 'organization', 'location']) })),
  attachments: z.array(z.object({ filename: z.string(), summary: z.string() })),
  quotes: z.array(z.string()),
})
export type Extraction = z.infer<typeof extraction>

// ---- Agent B: risk and graph ----

export const entityRef = z.object({ name: z.string(), type: entityType })
export type EntityRef = z.infer<typeof entityRef>

export const relationship = z.object({
  source: z.string(),
  type: z.string(),
  target: z.string(),
  evidence: z.string(),
})
export type Relationship = z.infer<typeof relationship>

export const assessment = z.object({
  rationale: z.string(),
  level: riskLevel,
  tags: z.array(z.string()),
  entities: z.array(entityRef),
  relationships: z.array(relationship),
})
export type Assessment = z.infer<typeof assessment>

/** A fact computed by code, not by a model. `floor` is the lowest level the email may end up with. */
export interface Signal {
  code: string
  tag: string
  floor: RiskLevel
  detail: string
}

/** How a stage produced its output: the model, or the rule-based fallback and why. */
export interface StageRun {
  engine: 'llm' | 'rules'
  model: string | null
  attempts: number
  durationMs: number
  error: string | null
}

// ---- API ----

export const EMAIL_STATUSES = ['queued', 'extracting', 'assessing', 'done', 'failed'] as const
export type EmailStatus = (typeof EMAIL_STATUSES)[number]

export interface EmailSummary {
  id: string
  from: string | null
  subject: string | null
  /** When the email was sent. Null for pasted text without headers. */
  date: string | null
  receivedAt: string
  status: EmailStatus
  level: RiskLevel | null
  tags: string[]
  /** True when a rule-based fallback produced any part of the result. */
  degraded: boolean
}

export interface GraphNode {
  id: string
  type: EntityType
  name: string
  emailIds: string[]
  /** Highest risk among the emails that mention this entity. */
  level: RiskLevel
}

export interface GraphEdge {
  id: string
  source: string
  target: string
  type: string
  evidence: string
  emailId: string
}

export interface Graph {
  nodes: GraphNode[]
  edges: GraphEdge[]
}

export interface EmailDetail extends EmailSummary {
  to: string[]
  body: string
  attachments: Attachment[]
  error: string | null
  extraction: { data: Extraction; run: StageRun } | null
  assessment: {
    level: RiskLevel
    /** What the agent said before signal floors were applied. */
    agentLevel: RiskLevel
    rationale: string
    tags: string[]
    signals: Signal[]
    run: StageRun
  } | null
  graph: Graph
}

export interface Health {
  llm: { model: string; local: boolean; available: boolean }
}

export interface ApiError {
  error: { code: string; message: string }
}

export const maxLevel = (a: RiskLevel, b: RiskLevel): RiskLevel =>
  RISK_LEVELS.indexOf(a) >= RISK_LEVELS.indexOf(b) ? a : b
