/**
 * Automatic sync: decides WHEN to sync. The storage-specific work stays in the engine it is given.
 *
 * Runs only while Obsidian is open. It never applies a plain deletion and stops when a conflict
 * needs review, so anything that could remove content still waits for a manual sync.
 */

import { App } from "obsidian";
import { sanitizeErrorMessage } from "../security/redact";
import type { VaultRelaySettings } from "../settings";
import { getActiveMutationLabel } from "./mutationCoordinator";
import { StorageManager } from "./storageManager";
import { getSyncTarget } from "./syncState";
import { SyncPreviewItem } from "./syncTypes";
import type { UnifiedSyncEngine } from "./unifiedSyncEngine";

/** Wait after the last vault change, so a burst of edits becomes one commit. */
export const AUTO_SYNC_QUIET_MS = 30_000;

export interface AutoSyncHost {
  app: App;
  getSettings: () => VaultRelaySettings;
  /** Resolves to undefined when the connection is not set up. */
  createEngine: () => Promise<Pick<UnifiedSyncEngine, "executeSync"> | undefined>;
  notify: (message: string) => void;
}

export class AutoSync {
  private timer: number | undefined;
  private isRunning = false;
  private isStopped = false;
  private lastNotice = "";

  constructor(private readonly host: AutoSyncHost) {}

  public scheduleAfterChange(): void {
    this.cancelTimer();
    if (!this.isEnabled()) return;
    this.timer = window.setTimeout(() => void this.run(), AUTO_SYNC_QUIET_MS);
  }

  public stop(): void {
    this.isStopped = true;
    this.cancelTimer();
  }

  public async run(): Promise<void> {
    if (!this.isEnabled()) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    if (this.isBusy()) {
      this.scheduleAfterChange();
      return;
    }

    this.cancelTimer();
    this.isRunning = true;
    try {
      const engine = await this.host.createEngine();
      if (!engine) return;

      // The first sync with a repository and branch is always manual, so the user reviews it.
      const state = await StorageManager.loadState(this.host.app);
      if (state.manualSyncTarget !== getSyncTarget(this.host.getSettings())) {
        this.notifyOnce("Run one manual sync to start automatic sync for this repository.");
        return;
      }
      if (!this.isEnabled()) return;

      const result = await engine.executeSync(undefined, { automatic: true });
      if (result.status === "FAIL" || (result.status === "ABORTED" && result.conflictCount === 0)) {
        this.notifyOnce(`Automatic sync failed: ${result.summaryMessage}`);
      } else {
        this.notifyAboutHeldItems(result.finalReport.items);
      }
    } catch (err) {
      if (getActiveMutationLabel(this.host.app)) this.scheduleAfterChange();
      else this.notifyOnce(`Automatic sync failed: ${sanitizeErrorMessage(err)}`);
    } finally {
      this.isRunning = false;
    }
  }

  private isEnabled(): boolean {
    return !this.isStopped && this.host.getSettings().autoSync === true;
  }

  private isBusy(): boolean {
    return this.isRunning || getActiveMutationLabel(this.host.app) !== undefined;
  }

  private notifyAboutHeldItems(items: SyncPreviewItem[]): void {
    const conflicts = items.filter((it) => it.category === "POTENTIAL_CONFLICT" || it.category === "DELETE_CONFLICT");
    const deletions = items.filter(isPlainDeletion);
    if (conflicts.length === 0 && deletions.length === 0) {
      this.lastNotice = "";
      return;
    }

    const parts: string[] = [];
    if (conflicts.length > 0) parts.push(`${conflicts.length} conflict(s) to review; automatic sync is paused`);
    if (deletions.length > 0) parts.push(`${deletions.length} deletion(s) to confirm`);
    this.notifyOnce(
      `Open the sync dashboard: ${parts.join(", ")}.`,
      [...conflicts, ...deletions].map((it) => `${it.category}:${it.path}`).join("\n")
    );
  }

  /** Repeats a notice only after something else was reported or the problem went away. */
  private notifyOnce(message: string, key = message): void {
    if (key === this.lastNotice) return;
    this.lastNotice = key;
    this.host.notify(message);
  }

  private cancelTimer(): void {
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    this.timer = undefined;
  }
}

/** A deletion that is not the source half of an exact move. */
export function isPlainDeletion(item: SyncPreviewItem): boolean {
  return (item.category === "LOCAL_DELETED" || item.category === "REMOTE_DELETED") && !item.movedTo;
}
