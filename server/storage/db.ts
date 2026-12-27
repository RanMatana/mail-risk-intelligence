import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

// Entities are stored once per (type, key) and linked to emails through mentions, which is what lets
// the same account or person connect several emails. Relationship types are free text on purpose:
// a new type needs no migration.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS emails (
    id TEXT PRIMARY KEY,
    from_address TEXT,
    to_json TEXT NOT NULL,
    sent_at TEXT,
    subject TEXT,
    body TEXT NOT NULL,
    attachments_json TEXT NOT NULL,
    status TEXT NOT NULL,
    error TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_emails_from_address ON emails(from_address);

  CREATE TABLE IF NOT EXISTS extractions (
    email_id TEXT PRIMARY KEY,
    data_json TEXT NOT NULL,
    run_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS assessments (
    email_id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    level TEXT NOT NULL,
    agent_level TEXT NOT NULL,
    rationale TEXT NOT NULL,
    tags_json TEXT NOT NULL,
    signals_json TEXT NOT NULL,
    run_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS entities (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    key TEXT NOT NULL,
    name TEXT NOT NULL,
    UNIQUE (type, key)
  );

  CREATE TABLE IF NOT EXISTS entity_mentions (
    email_id TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    PRIMARY KEY (email_id, entity_id)
  );
  CREATE INDEX IF NOT EXISTS idx_entity_mentions_entity_id ON entity_mentions(entity_id);

  CREATE TABLE IF NOT EXISTS relationships (
    id TEXT PRIMARY KEY,
    email_id TEXT NOT NULL,
    source_id TEXT NOT NULL,
    type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    evidence TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_relationships_email_id ON relationships(email_id);
`

export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec(SCHEMA)
  return db
}
