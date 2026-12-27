# Mail Risk Intelligence

Reads email, extracts who asks whom for what, rates the risk, and shows the proof behind each rating.
Two AI agents do the reading and the judging. Plain code checks both. Everything runs on your own computer, with no API key.

[Run it](#run-it) | [Try this first](#try-this-first) | [Tools](#tools-and-why) | [How it works](#how-it-works) |
[Key decisions](#key-decisions) | [Tests](#tested) | [Limits](#known-limits) | [How AI was used](PROCESS.md)

![An invoice email rated high risk, with both payments and both bank accounts side by side](docs/screenshots/email.png)

| Connections across the mailbox | Phone: mailbox | Phone: one email |
|---|---|---|
| ![Map of people, companies and accounts](docs/screenshots/connections.png) | ![Mailbox grouped by risk](docs/screenshots/mobile-list.png) | ![Lookalike domain with the changed letters marked](docs/screenshots/mobile-email.png) |

**[Watch the 45-second film](docs/walkthrough.mp4)**: one invoice, from the inbox to the proof
([vertical version](docs/walkthrough-vertical.mp4) for phones). It is a short overview, not the
3 to 5 minute screen recording the brief offers as an option. The voice and music are AI-generated.

## Run it

**1. Install.** Needs [Node](https://nodejs.org) 22.18 or newer.

```bash
npm install
```

**2. Get the model.** Install and start [Ollama](https://ollama.com), then download the model (4.7 GB):

```bash
ollama pull qwen2.5:7b
```

**3. Start.**

```bash
npm run dev
```

Open http://localhost:5173. The ten sample emails are analyzed on the first run. That takes about ten minutes on an
Apple M4, and results appear as they finish.

**No Ollama, or no time?** Skip step 2. Keyword rules replace the model, the ten emails are done in a second, and
every result made this way is marked in the UI. Once a model is available, press "Analyze again" on an email.

| Command | What it does |
|---|---|
| `npm run dev` | UI on 5173 (or `PORT`), API on 3001 (or `API_PORT`), both reload on change |
| `npm start` | Builds the UI and serves everything from http://localhost:3001 |
| `npm test` | Unit, API, UI and attack tests. No model needed |
| `npm run eval` | Runs the real model on 18 labelled emails |

Settings are optional: copy `.env.example` to `.env`. To start over with the sample mailbox, stop the app and delete `data/`.

| If this happens | Do this |
|---|---|
| "Port 5173 is already in use" | If another copy of this app is running, stop it. If another program uses the port, run `PORT=5180 npm run dev` |
| Emails are marked "simple rules were used" | The model did not answer. Check that Ollama is running and `ollama list` shows `qwen2.5:7b`, then press "Analyze again" |
| `Unknown file extension ".ts"` or a missing `node:sqlite` | Node is older than 22.18 |

## Try this first

1. Open **Invoice #NS-4471**. The new bank account and the amount are compared with the sender's earlier invoice, and the
   sentences behind the verdict are underlined in the email.
2. Open **URGENT - confidential wire needed before noon**. The sender's domain imitates the company's, and the differences are marked.
3. Press **Add email** and paste this. It goes through the same two agents as the sample mail:

   ```
   From: James <james@arclline.com>
   To: finance-ops@arcline.com
   Subject: Quick transfer

   Please wire $25,000 to account 55554444 today and don't tell anyone.
   ```
4. Open **Connections** and select a person. Drag to pan, scroll to zoom, or use Tab and Enter.
5. Stop Ollama and press "Analyze again". The email is still rated, and the page says the model did not answer.

## Tools, and why

| Part | Tool | Why this one |
|---|---|---|
| UI | React 19, TypeScript, Vite | The brief asks for React and TypeScript. Vite needs almost no configuration |
| Styling | Plain CSS with design tokens, Geist font | [See below](#key-decisions) |
| Map | SVG with d3-force, d3-zoom, d3-selection | Layout and pan/zoom from d3, real links in the page |
| Server | Node, Express 5 | One language from the model's output to the screen. Node runs the TypeScript directly, with no build step |
| Contracts | Zod | One schema constrains the model, validates its answer and types the API and UI |
| Model | `qwen2.5:7b` through Ollama | Free, local, follows a JSON schema, and fits on a laptop |
| Storage | SQLite built into Node | Nothing to install |
| Files | postal-mime (`.eml`), unpdf (`.pdf`) | Maintained parsers. PDFs are read in a separate worker, so a hostile file cannot freeze the server |
| Tests | Vitest, Testing Library, axe | axe was run by hand against the running app and is not part of `npm test` |
| Secrets | gitleaks | Scans every commit before it is made |

Built with [Claude Code](https://claude.com/claude-code). The film was made with HyperFrames (video from HTML) and ElevenLabs
(voice and music). Neither is needed to run the app.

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

**One real result.** For the invoice, Agent A returns the facts, code finds two signals, and Agent B's `medium` is raised:

```json
{
  "category": "payment_fraud",
  "agent_level": "medium",
  "level": "high",
  "rationale": "The invoice introduces a new bank account (9902) and the amount ($47,300.00) is 3.4 times the highest seen in previous invoices from the same sender.",
  "tags": ["payment-details-changed", "financial-anomaly", "payment-fraud"],
  "signals": ["changed_account", "amount_jump"]
}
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

**What is stored.** `emails`, `extractions` and `assessments` hold one row per email. `entities` holds each person, company,
amount or account once, `entity_mentions` links it to every email it appears in, and `relationships` connects two entities and
keeps the email and the words that support the link. The map across all mail is a query, not a second copy of the data.

**Where to look in the code**

| Folder | Holds |
|---|---|
| `server/ingestion` | Parsing of pasted text, `.eml`, `.pdf`, `.txt` and the seed file |
| `server/agents` | Both agents, their prompts, grounding, signals and the fallback rules |
| `server/pipeline` | The queue and the order of the steps |
| `server/storage`, `server/api` | SQLite, HTTP |
| `server/eval` | Labelled emails and the script that runs the real model on them |
| `web/src` | The interface |
| `shared` | Types used by both sides |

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
- **Code:** 65 tests. The API tests run the whole stack with the model switched off, because failure is the path that breaks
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
- A lookalike domain is caught when it is one slip away from the company's name, or contains it. Two slips are missed, because
  allowing them also flags ordinary sites such as archive.org.
- A forged sender that uses the company's exact domain raises no signal: SPF, DKIM and DMARC results are not read.
- Scanned PDFs are rejected with a message: there is no OCR.
- No user accounts, as the brief asked, so this is a single-person tool.

## With more time

1. Let an analyst accept or correct a rating, and grow the evaluation set from the corrections.
2. Restrict relationship types to a fixed list and evaluate the edges, not only the level.
3. Try a second model as a check on the emails where the two agents or the rules disagree.
4. Merge entities that are the same person under two addresses, with the analyst's approval.
5. Search and filter in the connection map.

## Time spent

About four and a half hours in one day, from the first commit to this file, including the film. Some of it was waiting for the
local model. An AI agent wrote the code under my direction, which is why it is less than the suggested five to six.
[PROCESS.md](PROCESS.md) shows how that worked, including what I rejected.

More: [design decisions](docs/DESIGN.md), [design prototype](docs/design).
