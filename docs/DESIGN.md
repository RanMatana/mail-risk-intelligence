# Design

Agreed before any code was written. Later changes are recorded in [PROCESS.md](../PROCESS.md).

## Intent

A compliance analyst opens the mailbox and sees quickly who is involved, what is being asked for and
what looks risky, with enough evidence to trust or reject the verdict.

## Flow

```
paste / file / seed -> ingestion -> SQLite (queued)
                                      |
                              pipeline worker, one email at a time
                                      |
        Agent A: extraction -> grounding -> signals (code) -> Agent B: risk + graph -> guardrails -> SQLite
             |                                                   |
             +-------- model down, slow or invalid --------------+--> rule-based fallback, marked in the UI
```

## Decisions

| Topic | Choice | Rejected | Why |
|---|---|---|---|
| Backend | Node, Express, TypeScript | FastAPI | One language, and one set of Zod contracts from model output to UI |
| Storage | SQLite built into Node | JSON file, Postgres | Real queries for the graph with nothing to install |
| LLM | Any OpenAI-compatible endpoint, local Ollama by default | One vendor SDK | Mail stays on the machine, and Groq is only a config change |
| Styling | One plain CSS file on design tokens | CSS Modules, Tailwind, UI kit | About ten components share most of their classes, so scoping would add files and solve nothing |
| Graph | SVG with d3-force and d3-zoom | Canvas graph libraries | Nodes are real elements, so keyboard and screen readers work |

## Rules the pipeline follows

1. **Model output is untrusted.** It is validated against a schema, and facts that do not appear in the email are dropped.
2. **Email content is untrusted.** It can carry instructions aimed at the model. Signals computed by
   code set a minimum risk level that no model answer can lower.
3. **Some risk is only visible across emails.** A changed bank account means nothing alone, so
   Agent B also receives signals computed from the sender's earlier emails.
4. **A failure degrades one email, never the app.** Each agent has its own fallback, and the UI says when one was used.

## Out of scope

User accounts, a live mailbox connection, OCR for scanned PDFs, cloud deployment.
