# GitHub Vault Relay Agent Rules

## Mission
GitHub Vault Relay is a conservative mobile GitHub-backed Obsidian vault sync plugin.
Data integrity and explicit failure are more important than convenience.

## Design Philosophy
GitHub Vault Relay prioritizes data integrity over the appearance of successful synchronization. When state is ambiguous, it stops or preserves both versions rather than guessing or silently overwriting data. GitHub remains compatible with external native Git workflows; GitHub Vault Relay does not assume exclusive ownership of the repository.

## Quality Gates
A task/checkpoint is NOT complete unless:
- `npm run lint` => PASS, 0 warnings
- `npm run typecheck` => PASS
- `npm run test` => PASS
- `npm run build` => PASS
- `npm run verify` => PASS

## No Hidden Debt
Never:
- suppress lint/type errors just to pass
- weaken rules to hide failures
- use `|| true`
- use CI `continue-on-error`
- exclude broken production files
- silently leave lint warnings
- claim PASS with known failing verification

## Safety Invariants
Preserve the current Vault Relay safety model:
- no force push
- no silent overwrite
- preserve conflicts
- revalidate remote HEAD before writes
- delete a file only when a synced baseline proves it was removed on the other side, and only in a sync the user started; if the remaining copy changed, keep it and ask. Automatic sync may remove only the old path of an exact move whose new path is already written
- the live `app.vault.configDir` (usually `.obsidian/`), `.git/`, `.trash/`, `_fit/` remain excluded by default
- `_vault-relay/` is user content: sync it like any other folder, and never write to it or clean it up
- an unreadable local file is skipped with a warning; never treat it as deleted
- automatic sync is off by default, runs only while Obsidian is open and only after a manual sync with the same repository and branch, and stops when a conflict needs review
- never overwrite a note that has unsaved text in an open editor
- PAT must never appear in logs/errors
- no Node-only runtime APIs on mobile
- no native Git/isomorphic-git unless explicitly approved

## Scope Discipline
Do not implement future checkpoints unless explicitly requested.
Do not opportunistically refactor unrelated working code.
Prefer small, auditable changes.

## Verification Honesty
Reports must distinguish:
- **PASS**
- **FAIL**
- **NOT RUN**
- **BLOCKED**

Never infer PASS from code inspection alone when an executable verification exists.
