# How this was built

Built with Claude Code as the coding agent, directed and reviewed by Ran Matana. This is a log kept
during the work, not a summary written afterwards.

## Working method

1. **Understand first.** The agent explained the brief back before proposing anything.
2. **Plan, then approval.** Code started only after the plan in [docs/DESIGN.md](docs/DESIGN.md) was approved.
3. **Stage by stage.** Each stage ends with type checks, tests and a commit.
4. **Look at real output.** Prompts are judged by what the local model returns for the ten seed emails.

## Decisions made by the human

- Invest in both tracks, UI and pipeline.
- Local model by default, and no secret in the repository at any point.
- Commit at the end of every stage, so the history shows the real order of work.

## Log

### Stage 0: brief and data
- The agent read the seed emails before designing. Two findings shaped the pipeline:
  - E004 is suspicious mostly *next to* E009: same vendor, new account, a much larger amount. The brief
    gives Agent B only Agent A's output, so cross-email signals were added as a separate step in code.
  - E010 is a whistleblower. The risk is the reported conduct, not the sender.

### Stage 1: foundation and storage
- `.gitignore` and a gitleaks pre-commit hook came before the first line of code.

### Stage 2: agents
- First run on `qwen2.5:7b`: facts were good, but the graph had invented addresses, bare domains as organizations and
  missing people. Fixed with code that resolves names, and clearer prompts.
- That prompt change made risk levels **worse**. The agent wrote "clearly insider trading" and still answered `medium`,
  and it read "no verified signals" on a normal invoice as a warning. An evaluation (`npm run eval`) was added at this
  point, because reading ten outputs by eye had missed it.
- The fix was a design change, not more prompt wording: the agent names a *category* of conduct, and code maps the
  category to a minimum level. Small models are good at naming and poor at grading.
- Five emails outside the seed data were added to check generalization. The rule-based fallback fails two of them
  (harassment, bribery), which is the honest limit of keyword rules.
- Two of the five helped shape the category definitions, so they no longer count as unseen.
- Result with `qwen2.5:7b`: 15 of 15. Three more emails were then written and run once, without changing anything: 3 of 3.
- Correct levels still hid wrong graph edges, such as the reported CFO "accusing" the compliance team. Code now allows
  an accusation or a threat only from the sender. Model-written relationships remain the weakest part of the output.

### Stage 3: API and ingestion
- Tests run the whole stack over HTTP with the model switched off, so the failure path is the one tested most.

### Stage 4: visual direction
- One screen was mocked up with real content before any React code: [docs/design](docs/design).
- Direction: color is reserved for risk, analysis is set in a sans serif and the original email in a serif, and the
  text behind the verdict is marked in the email itself.
- **The human rejected this direction**: "it does not feel like a product". Fair: it was three columns of text, and the
  proof behind a verdict was described instead of shown.
- The second version is a clickable prototype filled with real model output. It groups mail by risk and gives each kind of
  risk its own proof: payments side by side, the letters that differ in a fake domain, the path out of the company.
  The human approved it.

### Stage 5: React UI
- The prototype's styles became the app's stylesheet. The components were written against the shared API types.
- The proofs needed values the API did not return, only sentences. Signals now carry structured `evidence`.
- Seeing real output on the map exposed a flaw no test covered: invoice numbers were drawn as bank accounts. Fixed, with a test.
- The browser console showed a CSP violation. The cause was zod in the browser bundle, probing for `eval`, because the UI
  imported one constant from the schema file. The constant moved to its own file, and the bundle lost a fifth of its size.
- `npm run dev` ignored `PORT` for the page itself, so a preview on that port showed the API's 404. `PORT` now belongs to the page.

### Stage 6: accessibility and security review
- axe ran on five screens at four widths. It found skipped heading levels, content outside landmarks, a hidden label
  that differed from the visible one, and no main heading on phones. By measurement, map nodes were 11 to 13 px on
  a phone, too small to tap. Now 24 px or more.
- A **separate agent** did the security review. It got the code and the threat model but not the opinion of the agent that
  wrote the code. It reported nine problems with measurements, and all nine led to a change. The worst: one email with 20,000 spaces after
  the word "account" froze the server, and froze it again after every restart.
- Two findings were flaws in the idea, not in the code: a sender could backdate an email to escape the comparison with
  earlier ones, and a phishing link behind innocent text was dropped before anyone looked at it.
- One suggested fix was rejected: marking interrupted emails as failed on restart. With the slow patterns gone, it would only
  punish people who restart the app.
- While fixing, one more was found: a fraudster's second email would have seen the new bank account as already known.
- The UI tests failed after an install with yarn. npm had been adding a missing dependency silently. It is now declared.

### Stage 7: walkthrough video
- The film follows one invoice through the system and then tours the screens. All app footage is recorded from the running app.
- Recording it exposed two bugs that the tests had missed. Without the model, "$47,300, due" was read as `$47,300,`. On
  phones and tablets the details panel of the map could not scroll, so part of it was out of reach. Both are fixed.
