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
