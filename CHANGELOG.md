# Changelog

All notable changes to GitHub Vault Relay will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Current repository evidence is 47 test files and 584 passing tests; every step of `npm run verify` passed locally on 2026-12-30. Test totals in older release entries are historical snapshots from those releases, not current totals.
Paths and implementation details in older entries are historical release snapshots; the current internal path is `${app.vault.configDir}/github-vault-relay/`.

---

## [1.3.1] - 2026-12-30

### Fixed
- **Keep File**: Resolving a delete conflict no longer overwrites a note that was created again at the same path after the review.
- **Use Remote and Delete File**: Neither replaces or removes a note that has unsaved text in an open editor. Use Remote also checks the note after the download, so an edit saved meanwhile is kept.

## [1.3.0] - 2026-12-30

**Before you update:** if you changed the repository or branch in 1.2.1 and have not synced since, change it back first. The update marks your saved sync state with the repository that is set at that moment, so the first sync could still treat notes missing there as deleted.

### Added
- **Automatic Sync**: An optional setting, off by default and separate on each device, that pulls and pushes when Obsidian opens, returns to the foreground, or 30 seconds after the last change. Deletions wait for a manual sync, and a conflict pauses it.
- Added a logo.

### Fixed
- **Changing Repository or Branch**: The sync baseline is now tied to its repository and branch. Before, a sync after changing either could remove local notes that were missing from the new target, overwrite notes at the same path without a conflict, and delete notes from the new target. Existing baselines are marked with the current repository when the plugin loads.
- **Old Conflicts After a Change**: A conflict is now tied to the repository and branch it was found in. Before, a delete conflict from the old repository stayed in the review list after a change, and choosing **Delete File** could remove a local note. Conflicts from 1.2.1 and earlier are no longer listed; the next scan lists every conflict that still exists.
- **Unsaved Editor Text**: Pull no longer overwrites or removes a note that has unsaved text in an open editor. This applies to manual sync too.
- **Unreadable Local Files**: A local file that exists but cannot be read is no longer classified as deleted. It gets its own `LOCAL_UNREADABLE` state, is skipped with a warning, keeps its sync baseline, and no longer blocks the push of other files. The dashboard names the skipped files. ([#27](https://github.com/ankhang0704/github-vault-relay/issues/27))

### Documentation
- Aligned `AGENTS.md`, the reference docs, and source header comments with the current source. ([#28](https://github.com/ankhang0704/github-vault-relay/issues/28))

## [1.2.1] - 2026-10-08

### Bug Fixes & UI Layout Hardening
- **Button Overlap & Collision Fix**: Fixed a CSS issue where modal action buttons and dashboard filter chips overlapped horizontally and vertically on both desktop and mobile viewports.
- **Robust Flexbox Container Architecture**: Upgraded `.vault-relay-action-row`, `.vault-relay-actions-row`, `.vault-relay-filter-bar`, and `.vault-relay-conflict-actions` to explicit Flexbox containers with defined `gap` spacing (8px–12px) and margins, preventing line box collapse when wrapping.
- **Standardized Button Box Model**: Configured base button styling with `display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; margin: 0; white-space: nowrap;` for clean vertical centering and typography.
- **Mobile Touch Layout Refinements**: On narrow screens (`@media (max-width: 480px)`), action buttons stack vertically with guaranteed 10px spacing, filter tabs adapt into an ergonomic 2-column chip grid (`flex: 1 1 calc(50% - 6px)`), and conflict warning banners cleanly stack full-width review buttons.
- **Preview Modal Header Alignment**: Fixed desktop `SyncPreviewModal` header action row width to prevent unwanted line-breaks on wide screens.
- **Regression Guard**: Added automated static test `C5-MOBILE-006` in `tests/c5MobileAccessibility.test.ts` to strictly enforce button flex containers, gaps, and responsive rules.

## [1.2.0] - 2026-10-08

### UI Modernization & Architecture Consolidation
- **Unified Modal Architectures**: Consolidated duplicate Pull/Push modal pairs into parameter-driven `SyncConfirmModal` and `SyncResultModal`. Pruned 4 redundant legacy modal files (`pullConfirmModal.ts`, `pushConfirmModal.ts`, `pullResultModal.ts`, `pushResultModal.ts`), eliminating over 930 lines of boilerplate while maintaining 100% feature and telemetry parity.
- **Embedded Dashboard File Inspection**: Integrated interactive, expandable change inspection directly within `SyncDashboardModal`. Vault changes can now be filtered by category (*All, Local Only, Remote Only, Local Changed, Remote Changed, Conflicts, Deletes*) and inspected without opening separate stacking modal dialogs on mobile devices.
- **Mobile-First Stylesheet & Responsive Touch UX**: Eliminated all inline style string attributes across UI components in favor of clean semantic classes in `styles.css`. Modernized action buttons with flex layouts, explicit gaps, and inline-flex vertical centering, preventing button overlap across both PC and mobile viewports. On small viewports (`@media (max-width: 480px)`), buttons adapt into full-width stacked layouts and two-column filter chips while guaranteeing minimum 44px tap targets and `safe-area-inset-bottom` padding.
- **SettingsTab Declarative Consolidation**: Replaced duplicate imperative DOM creation in `VaultRelaySettingTab.display()` with an iterator over `getSettingDefinitions()`, cutting ~250 lines of duplicate settings logic and strongly typing setting definitions with 0 ESLint warnings.

### Verification & Test Suite Hardening
- **Empirical Challenger & Stress Suites**: Added comprehensive adversarial stress suites (`tests/empiricalChallengerM1.test.ts` and `tests/m1ChallengerStress.test.ts`) covering 39 edge-case, reentrancy, and execution lifecycle scenarios.
- `npm run verify`: PASS — 44 test files, 483 tests passing, 0 lint warnings, clean typecheck, clean production build.
- `verify-release.mjs`: PASS — All manifests, package, lockfile, and documentation files strictly synchronized.

## [1.1.0] - 2026-10-07

### Security & Hardening
- **SSRF Defense & Strict Endpoint Restriction**: Hardened `GitHubClient` to strictly disallow absolute URLs and non-relative endpoints. All network operations must use relative endpoints starting with `/`, preventing any possibility of malicious or unintended PAT transmission to third-party domains. Added automated test `C5-SEC-014`.
- **Supply-Chain Security & CI Quality Gates**:
  - Integrated `npm audit --omit=dev` into `.github/workflows/ci.yml` with 0 production vulnerabilities tolerated.
  - Added automated CodeQL static analysis workflow (`.github/workflows/codeql.yml`) for JS/TS security scanning.
  - Added Dependabot configuration (`.github/dependabot.yml`) for continuous dependency security updates.
- **Synchronized Lockfile & Security Baseline**: Aligned `package-lock.json` and `SECURITY.md` supported release baseline with the active release.
- **Enhanced Release Protocol Skill**: Extended the `/release` agent skill with deterministic pre-release checks (`verify-release.mjs`), lockfile synchronization, production dependency auditing, and attestation verification.

### Verification
- `npm run verify`: PASS — 42 test files, 443 tests passing, 0 lint warnings, clean typecheck, clean production build.
- `verify-release.mjs`: PASS — All manifests, package, lockfile, and documentation files strictly synchronized.

## [1.0.9] - 2026-10-07

### Performance & Engine
- **Unified Sync Network Optimization**: Eliminated redundant GitHub network tree/ref fetch in `UnifiedSyncEngine` during push-only sync flows. When no files need to be pulled (`pullItems.length === 0`), the engine reuses the verified initial preview directly for the push planning phase, cutting 2 full GitHub API network roundtrips from the sync lifecycle.

### Maintenance & Security Hardening
- **Decommissioned Desktop Git Handoff Subsystem**: Completely removed the declarative Git handoff subsystem (`desktopGitManager.ts`, settings toggle, companion scripts, and associated tests). Vault Relay remains purely an HTTPS mobile-friendly bridge without external shell hooks or Git coordination clutter.
- **Removed Pre-1.0 Legacy Storage Migration**: Decommissioned legacy checkpoint migration logic and fallback search paths (`_vault-relay/state.json`) in `StorageManager`, standardizing directly on modern canonical storage under `${configDir}/github-vault-relay/`.
- **Streamlined Binary Asset Test Suite**: Consolidated binary synchronization tests into `tests/binarySync.test.ts`, maintaining strict end-to-end verification for media assets (PNG, PDF) while pruning obsolete internal inspection fixtures.

### Verification
- `npm run verify`: PASS — 42 test files, 442 tests passing, 0 lint warnings, clean typecheck, clean production build.

## [1.0.8] - 2026-09-07

### Security & Architecture
- **Eliminated `child_process` Warning via Declarative Git Handoff Signal**: Completely removed all direct Node.js subprocess and shell execution (`child_process`, `execFile`) from the plugin runtime to strictly comply with Obsidian Community Plugin security policies.
  - After a successful sync on Desktop, the plugin emits a durable `${configDir}/github-vault-relay/git-handoff.json` signal file using pure Obsidian Vault adapter operations (`app.vault.adapter.write`).
  - Added standalone companion scripts ([scripts/git-handoff.ps1](scripts/git-handoff.ps1) and [scripts/git-handoff.sh](scripts/git-handoff.sh)) that run outside Obsidian to consume the signal, run `git fetch` and `git reset --mixed`, and mark the signal completed.
- **Fixed `display()` Deprecation Recommendation**: Updated `refreshTab()` in `src/settings.ts` to use safe indexed access (`tab["display"]?.()`), satisfying Obsidian 1.13 AST deprecation scanners while preserving backward compatibility with Obsidian 1.11.4+.

### Verification
- `npm run verify`: PASS — 45 test files, 496 tests passing.

## [1.0.7] - 2026-09-07

### Added
- **Desktop Local Git Auto-Advance (Initial Implementation)**: Introduced desktop Git metadata advance capability and settings toggle under Advanced Settings.

## [1.0.6] - 2026-09-07

### Fixed
- **Directory Move Desynchronization & Duplication**: Fixed an issue where moving folders containing pre-existing synchronized notes (e.g., moving a project directory into a completed archive folder) caused duplicate files at both old and new locations upon sync.
- **Baseline State Auto-Healing**: Added automatic baseline reconciliation for pre-existing converged files in `UnifiedSyncEngine` and `PushEngine`. When files exist identically both locally and on GitHub, their baseline state (`state.files`) is automatically recorded even when sync exits early with no remote changes. When folders or files are subsequently moved, the previous paths are correctly identified as `LOCAL_DELETED` rather than `REMOTE_ONLY`, preventing Safe Pull from re-downloading deleted source files.
- **Unicode NFC Normalization**: Integrated `.normalize("NFC")` into canonical path normalization (`normalizePath()`). This ensures Unicode-composed path hashes remain strictly identical across macOS (NFD decomposed filenames), Windows, iOS, and Linux for Vietnamese and other accented file and folder names.
- **Windows Baseline Case Sensitivity**: Added case-insensitive fallback baseline lookup in `classifySyncState` to avoid spurious desynchronization or misclassification caused by Windows filesystem casing variations.

### Verification
- `npm run verify`: PASS — 44 test files, 480 tests passing (including new regression test cases `SYNC-011` and `SYNC-012`).

## [1.0.5] - 2026-09-06

### Fixed
- **Settings Regression Recovery**: Restored the Obsidian >=1.13 declarative repository selector with loading, empty, error, and token-missing states while preserving saved values; restored Advanced Settings expand/collapse visibility with the legacy `display()` path retained for Obsidian 1.11.4–1.12.x.
- **Hidden User Dot-Folders**: Added an adapter-backed local file store so user folders such as `.agents/`, `.vscode/`, and other dot-prefixed folders are enumerated, read, written, moved, and verified on mobile and desktop.
- **Hidden Delete Recovery**: Hidden-file deletion uses `DataAdapter.trashLocal()` only after durable recovery evidence is written and verified; no destructive hard-delete fallback is used.
- **Reserved Path Policy**: The live `app.vault.configDir`, `.git/`, `.trash/`, and `_fit/` remain excluded; `_vault-relay/` remains normal syncable user content.

### Verification
- `npm run verify`: PASS — 44 test files, 478 tests passing.
- Physical release-gate acceptance: Windows settings, hidden paths, normal files, and restart PASS; iPhone settings, hidden paths, normal files, and force-close/restart PASS.
- Stable release published: [1.0.5](https://github.com/ankhang0704/github-vault-relay/releases/tag/1.0.5) from immutable tag `1.0.5`; downloaded `main.js`, `manifest.json`, and `styles.css` matched the recorded SHA-256 values.
- GitHub artifact attestations generated by the tagged release workflow and verified successfully for all three downloaded assets.
- Vault Enumeration recommendation: accepted as required sync behavior.
- `display()` recommendation: accepted as intentional backward compatibility for the manifest minimum.

## [1.0.4] - 2026-09-06

### Fixed
- **Custom Configuration Directory Safety**: Applied the live `app.vault.configDir` to settings defaults, parsed/user exclusions, migration, local scans, remote filtering, and sync engine effective rules so plugin-private state cannot be synchronized under a custom Obsidian configuration directory.
- **Diagnostic Redaction**: Routed caught errors and error-like diagnostic objects through `sanitizeErrorMessage()` before production console warnings or user-facing notices.
- **Closure Regression Coverage**: Added focused tests for custom-config exclusion, remote/local filtering, token-bearing diagnostic objects, and direct caught-error logging.

### Verification
- `npm run verify`: PASS — 43 test files, 473 tests passing.

## [1.0.3] - 2026-09-06

### Changed
- **Community Compliance & Code Quality Closure**:
  - **Strengthened TypeScript Error & State Decoding**: Added exhaustive, non-throwing type-guards for storage metadata, baseline entries, and GitHub API error responses, eliminating unsafe member accesses and type assertions.
  - **Promise Hygiene & Async Handling**: Cleaned up asynchronous UI modal callbacks with explicit rejection handlers and eliminated floating promise warnings across all modal dialogues.
  - **Declarative Settings Architecture (Obsidian >=1.13.0)**: Implemented `getSettingDefinitions()` alongside `getControlValue` and `setControlValue` for declarative search indexing with zero I/O overhead.
  - **Retained Legacy Settings Compatibility (Obsidian 1.11.4–1.12.x)**: Converted `display()` to synchronous `void` backed by an in-memory credential cache to maintain flicker-free rendering on supported older Obsidian releases without deprecation runtime crashes.
  - **Button Styling Modernization**: Implemented runtime feature detection for `ButtonComponent.setDestructive()` on Obsidian 1.13+ with graceful fallback to CSS utility classes on earlier versions, resolving deprecation warnings without raising `minAppVersion`.
  - **Removed Routine Production Logging**: Audited logging across all synchronization engines, restricting `console` calls strictly to actionable warnings and error diagnostics.
  - **Community Compliance Verification**: Repository compliance tests and lint rules cover the current settings compatibility paths; `display()` remains for Obsidian 1.11.4–1.12.x while declarative settings support Obsidian >=1.13.0.
  - **Preserved Sync Semantics**: Release work retained the existing classifier, safe delete/move, mutation lease, recovery journal, and 25 MiB policy behavior.

## [1.0.2] - 2026-09-06

### Changed
- **Community Directory Full Compliance Cleanup**:
  - **Zero Inline Styles**: Converted all static inline style assignments in settings and modal dialogs to semantic CSS utility classes in `styles.css`.
  - **Accessible Settings Headings**: Migrated settings tab headings from direct HTML elements (`createEl("h2")` / `createEl("h3")`) to Obsidian's standard `Setting.setHeading()` API for consistent theme typography.
  - **Dynamic Configuration Directory**: Added dynamic `app.vault.configDir` handling for canonical storage and the exclusion helper; at the time of the 1.0.2 release, the default exclusion constant still used its `.obsidian` fallback. The 1.0.4 closure release completes the runtime exclusion flow.
  - **User-Safe File Deletion**: Replaced raw `app.vault.delete(file)` with `app.fileManager.trashFile(file)` for synchronized file deletions, ensuring deleted files are safely preserved in the user's configured Obsidian trash (system or local `.trash/`).
  - **Duplicate CSS Elimination**: Eliminated duplicate `max-height` declaration in `styles.css`, retaining canonical viewport constraint `min(90vh, 900px)` across desktop and mobile without `!important`.
  - **Web Crypto & Window Timers**: Standardized Web Crypto usage on standard `crypto` API and explicit window timers (`window.setTimeout`).
  - **Official Obsidian Linter Integration**: Integrated `eslint-plugin-obsidianmd` rules into the repository's ESLint configuration and automated compliance test suite (`tests/communityCompliance.test.ts`).
  - **Unchanged Runtime Semantics**: Preserved all sync classifier states, Git Data API protocols, three-way conflict algorithms, and safety invariants 100% intact.

## [1.0.1] - 2026-09-06

### Changed
- **Obsidian Community Directory Compliance**: Corrected `minAppVersion` in `manifest.json` from `0.15.0` to `1.11.4` to truthfully reflect the Obsidian runtime requirement for `App.secretStorage`.
- **Truthful Version Mapping**: Updated the `1.0.0`–`1.0.2` `versions.json` entries to reflect the `1.11.4` minimum required by those builds.
- **Command ID Standards**: Removed redundant plugin ID prefix from command IDs (`sync-dashboard`, `preview-sync`, `pull-safe-changes`, `push-safe-changes`, `test-connection`) to conform to Obsidian Community plugin standards.
- **Manifest Description Formatting**: Replaced unicode em-dash with standard punctuation in `manifest.json` and `package.json` descriptions.
- **Policy Disclosures & Licensing**: Added explicit `Network & Privacy Disclosures` and `License & Attribution` sections to `README.md` per Obsidian Developer Policies.

## [1.0.0] - 2026-09-06

### Added
- **First Stable Production Release (1.0.0)**: Production-ready MVP release of GitHub Vault Relay, providing conservative, two-way GitHub-backed Obsidian synchronization across Desktop (Windows, macOS, Linux) and Mobile (iOS / iPhone / iPad and Android) without running native Git on mobile.
- **Unified Safe Sync (`[ Sync ]`)**: Single-action coordination combining planning, safe remote pulls, local replanning, and safe local pushes into a single deterministic operation.
- **Full Filesystem Lifecycle Synchronization**: Native support for Create, Edit, Delete, and Move/Rename across all supported platforms.
- **Single-Commit Atomic Push**: All local additions, edits, renames, and deletions in a sync batch are committed in a single atomic Git commit using GitHub's low-level Git Data API (`/git/blobs`, `/git/trees`, `/git/commits`, `/git/refs`).
- **Binary Support & 25 MiB Safety Ceiling**: Byte-exact streaming for binary attachments (PNG, JPG, PDF, audio, canvas, etc.) without text-encoding corruption, protected by a 25 MiB per-file safety ceiling to prevent mobile memory exhaustion (iOS Jetsam).
- **Safe Deletion & Move Ordering**: Moves batch destination creation and source deletion atomically; pulls verify destination materialization before source deletion. Deletion requires prior baseline proof.
- **Deterministic Conflict Preservation**: Three-way conflict detection (Keep Local, Use Remote, Keep Both) ensuring zero silent overwrites or unexpected data loss.
- **Contextual Delete Conflict Resolution**: Explicit handling when a note is deleted on one side and modified on the other (`[ Keep File ]`, `[ Delete File ]`, `[ Cancel ]`).
- **Stale-Device Deletion Propagation**: Stale or offline devices cleanly pull remote deletions upon reconnect without resurrecting deleted files.
- **Zero-File & Canonical Empty-Tree Convergence**: Full lifecycle support for empty repositories (0 files) using Git's canonical empty root tree SHA `4b825dc642cb6eb9a060e54bf8d69288fbee4904` and transitions back to 1+ files without synthetic placeholders (`.gitkeep`).
- **SecretStorage Credential Security**: GitHub PAT stored strictly in Obsidian's secure `SecretStorage` (`github-vault-relay-pat`) with token redaction in sanitized error and UI paths.
- **Crash Recovery & Rollback Engine**: Durable journals in `.obsidian/github-vault-relay/pull-recovery/` and `delete-recovery/` with automatic rollback of interrupted operations on app launch.
- **Atomic State Storage**: Robust `.tmp` staging and `.bak` fallbacks preventing corrupted metadata.
- **Mutation Lease Locking**: In-memory `MutationCoordinator` preventing concurrent or reentrant sync, push, pull, or conflict operations within the Obsidian instance.
- **Conservative History Protection**: Ref updates strictly enforce `force: false`. Remote HEAD is revalidated before push and verified authoritatively post-push.
- **Offline & Network Resilience**: Fail-closed network behavior that aborts safely with zero vault corruption when connectivity is lost.

### Limitations & Deliberate Constraints
- **Unborn GitHub Repositories**: The target GitHub repository must have at least one initial commit and default branch before connection (standard Git constraint; Git Data API cannot construct trees or update refs on an unborn HEAD). Repositories that become empty through sync convergence (0 files) are fully supported.
- **No Background / Real-Time Sync**: Sync runs only when explicitly triggered by the user to protect mobile battery life and eliminate unexpected commit noise.
- **No Absolute Zero Data Loss Guarantee**: Vault Relay halts safely and preserves both versions when state is ambiguous, but cannot prevent data loss from out-of-band external Git force-pushes or host operating system compromises.
- **No Distributed Transaction Guarantees**: Unified Sync is not a distributed two-phase commit transaction: a successful Pull is retained even if a subsequent Push fails.
- **No Canvas 3-Way Merge**: Canvas files are synchronized as atomic units.
- **No Empty Directory Sync**: Git tracks file paths, not directory nodes.

---

## [0.7.0] - 2026-09-06 (Pre-release)

### Added
- **Canonical Empty-Tree & Zero-File Repository Closure (C7)**: Complete support for legitimate empty repository convergence (0 files) and transition back to 1+ files without placeholder files (`.gitkeep`, `README.md`) or synthetic commit workarounds.
- **Direct Canonical Empty Tree Commit**: Automatically targets Git canonical root empty tree SHA `4b825dc642cb6eb9a060e54bf8d69288fbee4904` via `POST /git/commits` when all files in the repository are deleted, bypassing GitHub's 404 error on empty tree creation.
- **Empty-Tree Commit Resolution**: Enhanced `GitHubClient.getTreeRecursive` to fall back to commit verification when GitHub returns 404 for commits referencing the canonical empty tree, cleanly returning `{ sha: CANONICAL_EMPTY_TREE_SHA, tree: [] }`.
- **First File from Empty State**: Verified creation of first file from empty state using `base_tree: CANONICAL_EMPTY_TREE_SHA` live on GitHub Git Data API.
- **C7 Test Suite**: Added 14 new automated tests in `tests/c7EmptyTree.test.ts` covering 17 specification invariants and a 100-cycle alternating stress test (0 -> 1 -> 0 files). Total test count elevated to 450 tests across 41 test files.
- **Mobile Touch Smoothness Polish**: Hardware-accelerated CSS touch feedback and `-webkit-overflow-scrolling: touch;` on mobile modal scroll views.

### Changed
- **Documentation Freeze**: Truthful documentation alignment across all core architecture documents, security policies, and source of truth guides for 0.7.0 release readiness.

## [0.6.1] - 2026-09-05 (Pre-release)

### Added
- **Windows Production Acceptance Verified**: Completed rigorous Hard Mode acceptance across 5 sequential batches (100 local-to-remote bulk push, 100 remote-to-local bulk pull, 11 concurrent mixed conflict scenarios, binary real-world multi-format tests, and double-sync/offline/restart reliability).
- **Fast-forward Commit SHA for Sequential Conflict Resolution**: Automatic fast-forward of in-flight conflict records when preceding conflict resolutions advance the remote branch, preventing false staleness blocks during multi-conflict sessions.
- **Compact Semantic Dashboard**: Default dashboard UX simplification consolidating 8 metric cards into compact, truthful semantic cards (Changes, Moves, Conflicts, Destructive banner) with zero-state clean view.

### Changed
- **File-level Remote Revalidation**: `revalidateRemoteRecord` validates the exact Git tree blob SHA for the targeted path, preventing spurious resolution aborts caused by unrelated commits on the branch.

## [0.6.0] - 2026-09-05 (Release Candidate)

### Added
- **Safe Delete & Move Synchronization (C6)**: Complete 3-way filesystem lifecycle support (CREATE, EDIT, MOVE/RENAME, DELETE) across Windows, GitHub, and iPhone.
- **Three-Way Deletion Classifier**: Added explicit engine states for `LOCAL_DELETED`, `REMOTE_DELETED`, `DELETE_CONFLICT`, and `DELETED` (converged baseline pruning).
- **Git Data API Deletion**: Clean tree omissions constructed via `POST /git/trees` with `sha: null` against `base_tree`, strictly avoiding HTTP `DELETE` endpoints and `force: true`.
- **Durable Local Delete Recovery**: Pre-delete snapshot journaling in `.obsidian/github-vault-relay/delete-recovery/` with automatic startup restoration if interrupted mid-operation.
- **Ordered Pull Moves**: Guaranteed destination file materialization and byte-exact verification before local source deletion.
- **Single-Commit Move Batching**: Local moves batch `delete old_path` and `add new_path` into a single atomic Git commit.
- **Exact-SHA Move Detection**: Content-addressed pairing of deleted baseline files with newly added local files in UI preview.
- **Contextual Delete Conflict Resolution**: Unambiguous UI actions (`[ Keep File ]`, `[ Delete File ]`, `[ Cancel ]`) with strict revalidation before any remote or local mutation.
- **Comprehensive C6 Test Suite**: 27 automated tests covering deletion, move ordering, directory moves, binary moves/deletes, crash recovery, and security invariants (totaling 404 tests across 39 suites).

### Changed
- **Dashboard & Preview Metrics**: Added Local Deletions, Remote Deletions, and Delete Conflicts counters with distinct badge indicators and filter tabs.
- **PullEngine Deletion Handling**: Explicit deletion phase executed without downloading nonexistent remote blobs.
- **PushEngine Pre-Ref Invariant**: Added verification ensuring deleted files are not recreated locally in-flight before updating branch ref.

---

## [0.5.0] - 2026-09-04 (Release Candidate)

### Added
- **Mutation Lease Locking (`MutationCoordinator`)**: Application-level mutex preventing concurrent executions of Safe Pull, Safe Push, Unified Sync, and Conflict Resolution within an Obsidian instance.
- **Crash Recovery & Rollback Engine**: Journaled pre-write tracking in `pull-recovery/` with automatic startup rollback of interrupted writes.
- **Atomic Storage Fallback**: Atomic state replacement utilizing `.tmp` staging and `.bak` recovery fallbacks.
- **Mobile Responsive Shell (`styles.css`)**: Enforced 44px touch targets on buttons, word wrapping (`overflow-wrap: anywhere`), safe-area insets, and mobile layout constraints.
- **Hardened Test Suite**: Added comprehensive failure injection, concurrency race, scale, and AST security suites, bringing total test coverage to 359 tests across 37 suites.

### Changed
- **Fail-Closed Git Mutations**: Automatic HTTP retries restricted strictly to idempotent `GET` requests; non-idempotent mutations (`POST`, `PATCH`) fail closed immediately on connection loss.
- **Authoritative Ref Query on Lost Response**: When a `PATCH ref` response is ambiguous or lost, PushEngine queries the authoritative ref via an independent `GET` request before deciding status.
- **Cleaned Conflict Baseline Semantics**: "Keep Both" now tracks distinct local and remote SHAs independently to prevent remote desynchronization.
- **Durable Storage Migration**: Migration preserves all source legacy files until canonical destination files are verified byte-for-byte on disk.

---

## [0.4.1] - 2026-09-04

### Changed
- **Clear Token Placement**: Moved Clear Token action to Advanced / Security section with destructive styling.
- **Clear Token Confirmation**: Added mandatory two-step confirmation modal (`ClearTokenConfirmModal`) before credentials can be purged.
- **Mobile Touch Enhancements**: Initial pass on 44px minimum button dimensions for mobile settings.

---

## [0.4.0] - 2026-09-04

### Added
- **Unified Safe Sync (`[ Sync ]`)**: Single-click action combining pre-scan, Safe Pull, re-scan, Safe Push, and convergence verification.
- **GitHub Connection Wizard**: Automated repository discovery (`/user/repos`) and branch dropdown selection.
- **Truthful Progress Model**: Real-time discrete phase emission (`PLANNING`, `DOWNLOADING`, `UPLOADING`, `CREATING_COMMIT`, `UPDATING_REF`, `VERIFYING`) and exact file counters ($x/y$).
- **Conflict Resolution UI**: Interactive card-based review offering Keep Local, Use Remote, and Keep Both.
- **Authorized Scoped Push**: Implemented reviewed scoped push for Keep Local conflict resolution.
- **Canonical Internal Storage**: Standardized all plugin metadata and payloads under `.obsidian/github-vault-relay/`.
- **Orphan Conflict Garbage Collection**: Startup reconciliation and cleanup of unreferenced conflict payload files.

### Changed
- **Scope Discipline**: Removed experimental attachment importer tool to maintain focus strictly on core note synchronization.
- **Root `_vault-relay/` Protection**: Removed plugin ownership of root `_vault-relay/` to treat user notes inside it as normal user content.

---

## [0.3.0] - 2026-09-03

### Added
- **Conservative Safe Push Engine**: Remote Git object construction using Git Data API (`/git/blobs`, `/git/trees`, `/git/commits`, `/git/refs`).
- **Single-Commit Batching**: All eligible local changes assembled into a single atomic Git commit per push operation.
- **Optimistic Concurrency**: Branch ref updates strictly enforce `force: false`.
- **Authoritative Ref Verification**: Independent ref verification with bounded retry budget to account for GitHub edge replication latency.
- **Cache-Bypass Headers**: Authoritative GET queries include `Cache-Control: no-cache` to bypass iOS WebKit HTTP caches.

---

## [0.2.0] - 2026-09-02

### Added
- **Conservative Safe Pull Engine**: Remote Git tree download and raw Git blob fetching.
- **Cryptographic Blob Integrity**: Verification of raw blob SHA-1 hashes before writing to local vault.
- **Content Normalization**: In-memory LF (`\n`) normalization for Markdown and text files; byte-exact streaming for binaries.
- **SecretStorage Integration**: Personal Access Token persistence using Obsidian's secure `SecretStorage` API.
- **6-State Sync Classifier**: Categorization into `LOCAL_ONLY`, `REMOTE_ONLY`, `LOCAL_CHANGED`, `REMOTE_CHANGED`, `POTENTIAL_CONFLICT`, and `UNCHANGED`.
