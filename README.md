# Mail Risk Intelligence

Reads email, extracts who asks whom for what, rates the risk, and shows the proof behind each rating.
Two AI agents do the reading and the judging. Plain code checks both.

![An invoice email rated high risk, with both payments and both bank accounts side by side](docs/screenshots/email.png)

| Connections across the mailbox | Phone: mailbox | Phone: one email |
|---|---|---|
| ![Map of people, companies and accounts](docs/screenshots/connections.png) | ![Mailbox grouped by risk](docs/screenshots/mobile-list.png) | ![Lookalike domain with the changed letters marked](docs/screenshots/mobile-email.png) |

## Run it

Needs Node 22.18 or newer and no API key.

```bash
npm install
```

Install [Ollama](https://ollama.com), then get the model (4.7 GB):

```bash
ollama pull qwen2.5:7b
```

```bash
npm run dev
```

Open http://localhost:5173. The ten sample emails are analyzed on the first run. That takes about ten minutes on an
Apple M4, and results appear as they finish.

**No Ollama, or no time?** Skip the second step. Keyword rules replace the model, the ten emails are done in a second, and
every result made this way is marked in the UI. Once a model is available, press "Analyze again" on an email.

| Command | What it does |
|---|---|
| `npm run dev` | UI on 5173 (or `PORT`), API on 3001 (or `API_PORT`), both reload on change |
| `npm start` | Builds the UI and serves everything from http://localhost:3001 |
| `npm test` | Unit, API, UI and attack tests. No model needed |
| `npm run eval` | Runs the real model on 18 labelled emails |

Settings are optional: copy `.env.example` to `.env`. To start over with the sample mailbox, stop the app and delete `data/`.

## How it works

```
paste / .eml / .pdf / .txt / seed
        |
   ingestion          server/ingestion   any input becomes one RawEmail
        |
   queue in SQLite    server/pipeline    one email at a time, continues after a restart
        |
   Agent A            server/agents      facts: people, amounts, dates, accounts, links, requests, quotes
        |
   grounding (code)                      drops what is not in the email, adds what the model missed
        |
   signals (code)                        lookalike domain, changed bank account, amount jump, company mail sent home, ...
        |
   Agent B                               category, rationale, level, tags, relationships
        |
   guardrails (code)                     minimum level, valid graph
        |
   SQLite             server/storage     entities stored once and linked to every email that mentions them
        |
   REST API           server/api
        |
   React UI           web/src
```

`shared/schema.ts` holds the contracts. The same Zod schemas constrain the model's output, validate it, and type the API and UI.

| Endpoint | |
|---|---|
| `GET /api/emails` | Mailbox with status, level and category |
| `GET /api/emails/:id` | Content, extraction, assessment, signals and graph of one email |
| `POST /api/emails` | `{ "text": "..." }`, returns 202 and the queued email |
| `POST /api/emails/upload` | File as the body, name in `X-Filename` |
| `POST /api/emails/:id/reprocess` | Analyze again |
| `GET /api/graph` | Entities and relationships of all emails |
| `GET /api/health` | Which model is used and whether it answers |

## Key decisions

**Code has the last word, not the model.** A 7B model names conduct well ("insider tip") and grades it badly (it said
"medium"). So Agent B picks a category, and code maps the category to a minimum level. Signals work the same way: a
lookalike domain is high risk even if the email talks the model into "safe". The UI says when the level was raised.

**Some fraud only shows across emails.** The brief gives Agent B only Agent A's output. The changed bank account in the
sample invoices is invisible that way, so code compares each email with the sender's earlier ones and passes on the result.

**Local model by default.** Mail like this should not leave the machine, and a reviewer should not need a key. The price is
speed: 30 to 90 seconds an email. Any OpenAI-compatible endpoint works by changing `.env`. Groq settings are included, but
I have not run them.

**Every failure costs one email, never the app.** An invalid answer is sent back once with the reason. If the model is
down or slow, that one agent is replaced by rules and the result is marked. Emails still queued when the app stops are
picked up on the next start.

**SQLite built into Node.** Real queries for the graph and nothing to install. Relationship types are free text, so a new
one needs no migration. A new entity type is one word in the schema.

**One plain CSS file on design tokens.** About ten components share most of their classes, so CSS Modules or Tailwind would
add a layer without solving a problem here. Color is reserved for risk. In a larger team I would choose CSS Modules.

**The graph is SVG, not canvas.** Every node is a real link, so it works with a keyboard and a screen reader and has its
own URL. This is comfortable up to a few hundred nodes. After that it needs canvas and filtering.

## Tested

- **Model:** `npm run eval` with `qwen2.5:7b` gave an accepted level to all 18 labelled emails: the 10 from the brief and 8 I
  wrote to test the edges, such as an urgent but routine request and an email that gives the model orders. The set is small,
  and I also used it while building, so it guards against regressions more than it measures accuracy.
- **Code:** 56 tests. The API tests run the whole stack with the model switched off, because failure is the path that breaks
  unnoticed.
- **Accessibility:** axe reports no violations on five screens at 1440, 820, 375 and 320 px, and in the add dialog. Checked by
  script: focus is visible and returns after the dialog, the map opens with a keyboard, reduced motion is respected. Not
  checked with a real screen reader.
- **Security:** reviewed by a separate agent that attacked the code. Each fixed attack has a test in
  `server/security.test.ts`, except the PDF bomb, which I checked by hand.

## Security

- No secret is in the repository. A pre-commit hook scans for them (`npm run hooks` turns it on, needs gitleaks).
- The server listens on this machine only, and refuses requests that come from other websites.
- Email is untrusted. It is shown as text, its links cannot be clicked, and its size and parsing time are limited.
- Email can also carry orders for the model. Code signals cannot be talked down, but **a threat worded in a new way, together
  with a successful injection, could still be rated too low**.

## Known limits

- Relationships written by the model are the weakest part of the output. Some are vague or redundant.
- The 18 evaluation emails are few, and I wrote eight of them. They catch regressions and do not prove accuracy.
- The model reads the first 12,000 characters. Longer email is marked "not fully checked" and rated at least low.
- The keyword rules used without a model are English only and miss context.
- Scanned PDFs are rejected with a message: there is no OCR.
- No user accounts, as the brief asked, so this is a single-person tool.

## With more time

1. Let an analyst accept or correct a rating, and grow the evaluation set from the corrections.
2. Restrict relationship types to a fixed list and evaluate the edges, not only the level.
3. Try a second model as a check on the emails where the two agents or the rules disagree.
4. Merge entities that are the same person under two addresses, with the analyst's approval.
5. Search and filter in the connection map.

## Time spent

About three and a quarter hours in one day, from reading the brief to this file. An AI agent wrote the code under my
direction, which is why it is less than the suggested five to six. [PROCESS.md](PROCESS.md) shows how that worked, including
what I rejected.

More: [design decisions](docs/DESIGN.md), [design prototype](docs/design).
