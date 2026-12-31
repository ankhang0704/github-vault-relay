# Handoff

## Goal and next action

1.3.1 is released and its documentation is merged. No work is in progress.

**First step: ask the maintainer for the result of the update to 1.3.1**, then agree on the next goal.
Open on the maintainer's side:

1. Update to 1.3.1 from inside Obsidian on one device. If the community page still shows an older
   version, use **Check for new releases** on the plugin's management page.
2. If not done yet, turn on Dependabot alerts in the repository's security settings, and choose the listing icon in
   **Edit listing** (Lucide icons only).

## State

- Captured on `main` at `64a657f`, in sync with `origin/main`. No other branches, open pull requests, or
  open issues.
- 1.3.0 (2026-12-30): automatic sync, a baseline and conflict records tied to one repository and
  branch, unreadable files skipped, unsaved editor text protected in Pull.
- 1.3.1 (2026-12-30): #41 keeps newer local text when a conflict is resolved
  (`src/sync/conflictManager.ts`). #42 moved CI to Node 22 and 24. #43 moved Vitest to 4.1.12.
- #45 refreshed the reference docs for 1.3.1 and added Track D to the manual test matrix.
- This note is tracked and public by the maintainer's decision (2026-12-31). #31 removed only the agent
  skills from `.agents/`. Keep credentials and private data out of this file.

## Decisions and blockers

- `main` accepts changes only through a pull request with the check `quality-gates (22.x)`. Keep that
  job name when the Node versions in `.github/workflows/ci.yml` change.
- A release needs one version in `package.json`, `package-lock.json`, `manifest.json`, `versions.json`,
  `CHANGELOG.md`, `README.md`, `SECURITY.md`, `docs/ARCHITECTURE.md`, `docs/MANUAL_TEST_MATRIX.md`, and
  `docs/PROJECT_SOURCE_OF_TRUTH.md`. Pushing a matching tag publishes it, so tag only on request.
- Four moderate `npm audit` advisories remain in development tools. They come from
  `eslint-plugin-obsidianmd` 0.6.0, which had no newer version. Do not run `npm audit fix --force`: it
  goes back to 0.0.2 and drops lint rules.
- Known gap: someone who changed the repository in 1.2.1 without syncing must change it back before
  updating. The changelog and both release pages say so.
- Later idea, not started: sync through Google Drive, OneDrive, and Cloudflare R2. The scope section in
  `CONTRIBUTING.md` needs a decision first, and `src/sync/pushEngine.ts` (1,289 lines) should be split
  before that work.

## Verification

- #45: CI and CodeQL PASS; lint, typecheck, build, and 584 tests PASS locally. Local Markdown links were checked;
  only two in the 1.0.8 entry of `CHANGELOG.md` point to removed scripts.
- 1.3.1: CI, CodeQL, and the release workflow PASS. The three release files match the source by SHA-256.
- Real Obsidian: the maintainer reported PASS for 1.3.0 on desktop and iPhone, and for Use Remote and
  Keep File in 1.3.1 (platform not recorded).
- NOT RUN: updating to 1.3.1 from inside Obsidian, and the rows in Track D of
  `docs/MANUAL_TEST_MATRIX.md`.
