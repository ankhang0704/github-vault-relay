/**
 * Switching repository or branch: a baseline from one repository must never decide what happens in another.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "obsidian";
import { VaultRelaySettings } from "../src/settings";
import VaultRelayPlugin from "../src/main";
import { ConflictManager } from "../src/sync/conflictManager";
import { PullEngine } from "../src/sync/pullEngine";
import { StorageManager } from "../src/sync/storageManager";
import { SyncEngine } from "../src/sync/syncEngine";
import { UnifiedSyncEngine, UnifiedSyncResult } from "../src/sync/unifiedSyncEngine";
import { FakeGitHub, settings, shaOf } from "./helpers/fakeGitHub";

describe.each([
  ["repository", { repo: "other-notes" }],
  ["branch", { branch: "draft" }],
])("Switching the %s", (_label, change) => {
  let app: App;
  let first: FakeGitHub;
  let second: FakeGitHub;
  const switched: VaultRelaySettings = { ...settings, ...change };

  const sync = (target: VaultRelaySettings, github: FakeGitHub): Promise<UnifiedSyncResult> =>
    new UnifiedSyncEngine(app, target, github.client(target)).executeSync();
  const notes = async (): Promise<Record<string, string>> => {
    const result: Record<string, string> = {};
    for (const file of app.vault.getFiles()) result[file.path] = await app.vault.read(file);
    return result;
  };

  beforeEach(async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    app = new App();
    first = new FakeGitHub();
    second = new FakeGitHub();
    await app.vault.adapter.write("a.md", "note a");
    await app.vault.adapter.write("b.md", "note b, longer");
    await sync(settings, first);
  });

  it("SWITCH-001: notes missing from the new target are uploaded, not removed from the vault", async () => {
    await second.put("readme.md", "already there");
    await sync(switched, second);
    expect(await notes()).toMatchObject({ "a.md": "note a", "b.md": "note b, longer" });
    expect(second.texts()).toMatchObject({ "a.md": "note a", "b.md": "note b, longer", "readme.md": "already there" });
  });

  it("SWITCH-002: a different note at the same path is a conflict, not an overwrite", async () => {
    await second.put("a.md", "unrelated text in the new target");
    const result = await sync(switched, second);
    expect((await notes())["a.md"]).toBe("note a");
    expect(second.texts()["a.md"]).toBe("unrelated text in the new target");
    expect(result.conflictCount).toBe(1);
  });

  it("SWITCH-003: a note deleted before the switch is not deleted from the new target", async () => {
    await second.put("a.md", "note a");
    await second.put("readme.md", "already there");
    await app.vault.adapter.remove("a.md");
    await sync(switched, second);
    expect(second.texts()["a.md"]).toBe("note a");
  });

  it("SWITCH-004: only looking at the new target keeps the old baseline", async () => {
    const before = await StorageManager.loadState(app);
    const report = await new SyncEngine(app, switched, second.client(switched)).generatePreview(true);
    expect(report.counts.LOCAL_ONLY).toBe(2);
    expect(await StorageManager.loadState(app)).toEqual(before);

    // Back on the first target, a deletion is still recognized
    await app.vault.adapter.remove("a.md");
    await sync(settings, first);
    expect(first.files.has("a.md")).toBe(false);
  });

  it("SWITCH-005: switching there and back removes and overwrites nothing", async () => {
    await second.put("only-second.md", "from the second target");
    await sync(switched, second);
    await sync(settings, first);
    const expected = { "a.md": "note a", "b.md": "note b, longer", "only-second.md": "from the second target" };
    expect(await notes()).toEqual(expected);
    expect(first.texts()).toEqual(expected);
    expect(second.texts()).toEqual(expected);
  });

  it("SWITCH-006: the old baseline is gone before the first file of the new target is written", async () => {
    await second.put("only-second.md", "from the second target");
    const targets: Array<string | undefined> = [];
    const createBinary = app.vault.createBinary;
    app.vault.createBinary = async (path, data) => {
      targets.push((await StorageManager.loadState(app)).target);
      return createBinary(path, data);
    };
    await new PullEngine(app, switched, second.client(switched)).executeSafePull();
    expect(targets).toEqual([(await StorageManager.loadState(app)).target]);
    expect(targets[0]).toBe(`octocat/${switched.repo}@${switched.branch}`);
  });

  it("SWITCH-007: resolving a conflict in the new target does not reuse the old baseline", async () => {
    await second.put("a.md", "unrelated text in the new target");
    const client = second.client(switched);
    const report = await new SyncEngine(app, switched, client).generatePreview(true);
    const manager = new ConflictManager(app, switched, client);
    const [record] = await manager.syncWithPreviewReport(report);
    expect((await manager.resolveUseRemote(record)).success).toBe(true);
    expect(Object.keys((await StorageManager.loadState(app)).files)).toEqual(["a.md"]);
  });

  it("SWITCH-008: a delete conflict of the old target cannot remove a note in the new one", async () => {
    first.files.delete("b.md");
    await first.commit("c.md", "note c");
    await app.vault.adapter.write("b.md", "note b, edited here");
    const review = async (target: VaultRelaySettings, github: FakeGitHub) => {
      const client = github.client(target);
      const manager = new ConflictManager(app, target, client);
      const report = await new SyncEngine(app, target, client).generatePreview(true);
      return { manager, records: await manager.syncWithPreviewReport(report) };
    };
    const before = await review(settings, first);
    expect(before.records).toMatchObject([{ path: "b.md", conflictType: "DELETE_REMOTE_LOCAL_MODIFIED" }]);

    await second.put("a.md", "unrelated text in the new target");
    const after = await review(switched, second);
    for (const record of after.records) await after.manager.resolveDeleteFile(record);
    expect((await notes())["b.md"]).toBe("note b, edited here");
    expect(after.records.map((record) => record.path)).toEqual(["a.md"]);

    // Resolving a conflict here keeps the one that still waits in the first target
    expect((await after.manager.resolveUseRemote(after.records[0])).success).toBe(true);
    expect(await after.manager.loadConflictRecords()).toEqual([]);
    expect((await before.manager.loadConflictRecords()).map((record) => record.path)).toEqual(["b.md"]);
  });
});

describe("Baselines from 1.2.1 and earlier", () => {
  const start = async (app: App, saved: VaultRelaySettings): Promise<void> => {
    const plugin = new VaultRelayPlugin(app, {
      id: "github-vault-relay",
      name: "GitHub Vault Relay",
      version: "0.0.0",
      minAppVersion: "1.11.4",
      description: "",
      author: "",
    });
    vi.spyOn(plugin, "loadData").mockResolvedValue(saved);
    await plugin.onload();
  };

  it("SWITCH-101: keep working after the update, and are protected from the next switch", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const app = new App();
    const first = new FakeGitHub();
    await app.vault.adapter.write("a.md", "note a");
    await app.vault.adapter.write("b.md", "note b, longer");
    await new UnifiedSyncEngine(app, settings, first.client()).executeSync();
    const legacy = await StorageManager.loadState(app);
    delete legacy.target;
    delete legacy.manualSyncTarget;
    await StorageManager.saveState(app, legacy);

    await start(app, settings);
    expect((await StorageManager.loadState(app)).target).toBe("octocat/notes@main");

    const other = { ...settings, repo: "other-notes" };
    const second = new FakeGitHub();
    await second.put("readme.md", "already there");
    await new UnifiedSyncEngine(app, other, second.client(other)).executeSync();
    expect(app.vault.getFiles().map((file) => file.path).sort()).toEqual(["a.md", "b.md", "readme.md"]);
  });

  it("SWITCH-103: a conflict without a recorded repository is not offered, but stays on disk", async () => {
    const app = new App();
    const github = new FakeGitHub();
    await app.vault.adapter.write("a.md", "note a");
    const legacy = {
      id: "1_a.md",
      path: "a.md",
      localSha: await shaOf("note a"),
      remoteSha: "",
      detectedAt: 1,
      conflictType: "DELETE_REMOTE_LOCAL_MODIFIED",
    };
    await StorageManager.saveConflictRecords(app, [legacy]);

    const manager = new ConflictManager(app, settings, github.client());
    expect(await manager.loadConflictRecords()).toEqual([]);
    await manager.recordConflict("b.md", "1".repeat(40), "2".repeat(40));
    expect((await manager.loadConflictRecords()).map((record) => record.path)).toEqual(["b.md"]);
    const saved: unknown = JSON.parse(await app.vault.adapter.read(StorageManager.getConflictsMetaFilePath(app)));
    expect(saved).toContainEqual(legacy);
  });

  it("SWITCH-102: different letter case in the owner or repository name is the same repository", async () => {
    const app = new App();
    const github = new FakeGitHub();
    await app.vault.adapter.write("a.md", "note a");
    await app.vault.adapter.write("b.md", "note b, longer");
    await new UnifiedSyncEngine(app, settings, github.client()).executeSync();
    await app.vault.adapter.remove("a.md");
    const renamed = { ...settings, owner: "OctoCat", repo: "Notes" };
    await new UnifiedSyncEngine(app, renamed, github.client(renamed)).executeSync();
    expect(github.files.has("a.md")).toBe(false);
  });
});
