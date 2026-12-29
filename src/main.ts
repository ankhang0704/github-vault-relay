/**
 * GitHub Vault Relay - Conservative GitHub-backed Obsidian Vault Sync Plugin
 * Main Plugin Entry Point (C4 Unified Sync)
 */

import { Notice, Plugin } from "obsidian";
import {
  CURRENT_SETTINGS_VERSION,
  DEFAULT_SETTINGS,
  VaultRelaySettings,
  VaultRelaySettingTab,
} from "./settings";
import { SyncDashboardModal } from "./ui/syncDashboardModal";
import { SyncPreviewModal } from "./ui/syncPreviewModal";
import { SyncConfirmModal } from "./ui/syncConfirmModal";
import { GitHubClient } from "./github/githubClient";
import { sanitizeErrorMessage } from "./security/redact";
import { CANONICAL_SECRET_KEY, getStoredPat } from "./security/secretStore";
import { StorageManager } from "./sync/storageManager";
import { AutoSync } from "./sync/autoSync";
import { UnifiedSyncEngine } from "./sync/unifiedSyncEngine";
import { ensureConfigDirExcluded, getDefaultExclusions, migrateLegacyExclusions } from "./sync/pathFilter";

export default class VaultRelayPlugin extends Plugin {
  public settings: VaultRelaySettings = DEFAULT_SETTINGS;
  private autoSync?: AutoSync;

  public async onload(): Promise<void> {
    await this.loadSettings();

    // Recover or roll back any local Pull write interrupted before its baseline was durable.
    try {
      await StorageManager.recoverInterruptedPullWrites(this.app);
    } catch (recoveryErr) {
      console.warn("[Vault Relay] Interrupted Pull recovery warning:", sanitizeErrorMessage(recoveryErr));
    }

    // Recover or finalize any local delete interrupted before its baseline was durable.
    try {
      await StorageManager.recoverInterruptedDeletes(this.app);
    } catch (deleteRecoveryErr) {
      console.warn("[Vault Relay] Interrupted Delete recovery warning:", sanitizeErrorMessage(deleteRecoveryErr));
    }

    try {
      await StorageManager.tagLegacyState(this.app, this.settings);
    } catch (tagErr) {
      console.warn("[Vault Relay] Baseline tagging warning:", sanitizeErrorMessage(tagErr));
    }

    // C4 Automatic Conflict Orphan Garbage Collection:
    // Reconcile and safely remove unreferenced payload files in ${configDir}/github-vault-relay/conflicts/
    try {
      await StorageManager.cleanOrphanConflictPayloads(this.app);
    } catch (gcErr) {
      console.warn("[Vault Relay] Automatic conflict payload GC warning:", sanitizeErrorMessage(gcErr));
    }

    this.startAutoSync();

    // Register Plugin Settings Tab
    this.addSettingTab(new VaultRelaySettingTab(this.app, this));

    // Register Primary Ribbon Icon: opens Unified Sync Dashboard
    this.addRibbonIcon("refresh-cw", "GitHub Vault Relay: Sync Dashboard", () => {
      new SyncDashboardModal(this.app, this).open();
    });

    // Register Primary Command: Open Sync Dashboard
    this.addCommand({
      id: "sync-dashboard",
      name: "Open Sync Dashboard",
      callback: () => {
        new SyncDashboardModal(this.app, this).open();
      },
    });

    // Backward-compatible Command: Preview Sync Status (Read-Only)
    this.addCommand({
      id: "preview-sync",
      name: "Preview sync status (Read-Only)",
      callback: () => {
        new SyncPreviewModal(this.app, this).open();
      },
    });

    // Backward-compatible Command: Pull Safe Remote Changes
    this.addCommand({
      id: "pull-safe-changes",
      name: "Pull safe remote changes (GitHub -> Local)",
      callback: () => {
        new SyncConfirmModal(this.app, this, "pull").open();
      },
    });

    // Backward-compatible Command: Push Safe Local Changes
    this.addCommand({
      id: "push-safe-changes",
      name: "Push safe local changes (Local -> GitHub)",
      callback: () => {
        new SyncConfirmModal(this.app, this, "push").open();
      },
    });

    // Register Command: Test GitHub Connection
    this.addCommand({
      id: "test-connection",
      name: "Test GitHub connection",
      callback: async () => {
        if (!this.settings.owner || !this.settings.repo) {
          new Notice("GitHub Vault Relay: Please configure your repository owner and name in settings.");
          return;
        }

        const notice = new Notice("GitHub Vault Relay: Testing GitHub connection...", 0);
        try {
          const token = await getStoredPat(this.app, this.settings.owner, this.settings.repo);
          if (!token) {
            notice.hide();
            new Notice("GitHub Vault Relay: No PAT found in secure storage. Please save a token in settings.", 6000);
            return;
          }

          const client = new GitHubClient({
            token,
            owner: this.settings.owner,
            repo: this.settings.repo,
            branch: this.settings.branch,
          });
          const result = await client.testConnection();
          notice.hide();

          if (result.success) {
            new Notice(
              `GitHub Vault Relay: Connected to ${result.repoFullName} on branch '${result.targetBranch}' (Read: ${
                result.canPull ? "OK" : "No"
              }, Write: ${result.canPush ? "OK" : "No"})`,
              6000
            );
          } else {
            new Notice(
              `GitHub Vault Relay: Connection failed: ${result.errorMessage || "Unknown error"}`,
              8000
            );
          }
        } catch (err) {
          notice.hide();
          const safe = sanitizeErrorMessage(err);
          new Notice(`GitHub Vault Relay: Connection error: ${safe}`, 8000);
        }
      },
    });
  }

  public onunload(): void {
    this.autoSync?.stop();
  }

  public async runAutoSync(): Promise<void> {
    await this.autoSync?.run();
  }

  private startAutoSync(): void {
    const autoSync = new AutoSync({
      app: this.app,
      getSettings: () => this.settings,
      createEngine: async () => {
        const { owner, repo, branch } = this.settings;
        const token = await getStoredPat(this.app, owner, repo);
        if (!token) return undefined;
        return new UnifiedSyncEngine(this.app, this.settings, new GitHubClient({ token, owner, repo, branch }));
      },
      notify: (message) => new Notice(`GitHub Vault Relay: ${message}`, 8000),
    });
    this.autoSync = autoSync;

    // Obsidian reports every existing file as created while it loads, so listen only afterwards
    this.app.workspace.onLayoutReady(() => {
      const onChange = (): void => autoSync.scheduleAfterChange();
      this.registerEvent(this.app.vault.on("create", onChange));
      this.registerEvent(this.app.vault.on("modify", onChange));
      this.registerEvent(this.app.vault.on("rename", onChange));
      this.registerEvent(this.app.vault.on("delete", onChange));
      this.registerDomEvent(document, "visibilitychange", () => {
        if (document.visibilityState === "visible") void autoSync.run();
      });
      void autoSync.run();
    });
  }

  public async loadSettings(): Promise<void> {
    const rawData = (await this.loadData()) as Partial<VaultRelaySettings> | null;
    const loaded = rawData || {};
    const previousVersion = typeof loaded.settingsVersion === "number" ? loaded.settingsVersion : 1;

    const savedExclusions = Array.isArray(loaded.excludedPaths)
      ? loaded.excludedPaths
      : getDefaultExclusions(this.app.vault.configDir);
    this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded, {
      excludedPaths: ensureConfigDirExcluded(savedExclusions, this.app.vault.configDir),
    });

    let needsSave = !Array.isArray(loaded.excludedPaths);

    if (this.settings.secretKey && this.settings.secretKey !== CANONICAL_SECRET_KEY) {
      this.settings.secretKey = CANONICAL_SECRET_KEY;
      needsSave = true;
    }

    // One-time migration: pre-v2 settings had _vault-relay/ in default exclusions.
    // In C4, _vault-relay/ is user-owned, so remove old persisted default once.
    // If user later explicitly re-adds it, settingsVersion is already 2 so it is preserved.
    if (previousVersion < CURRENT_SETTINGS_VERSION) {
      this.settings.excludedPaths = migrateLegacyExclusions(this.settings.excludedPaths, this.app.vault.configDir);
      this.settings.settingsVersion = CURRENT_SETTINGS_VERSION;
      needsSave = true;
    }

    if (needsSave) {
      await this.saveSettings();
    }
  }

  public async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
