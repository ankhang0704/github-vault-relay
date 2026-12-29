/**
 * Unreadable local files (issue #27)
 *
 * A file that exists in the vault but cannot be read must never be treated as deleted.
 * It is skipped with a warning, its baseline is kept, and other files still sync.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { App, RequestUrlParam, RequestUrlResponse, TFile } from "obsidian";
import { GitHubClient } from "../src/github/githubClient";
import { calculateCanonicalGitBlobSha, calculateRawGitBlobSha } from "../src/sync/hashUtils";
import { PullEngine } from "../src/sync/pullEngine";
import { PushEngine } from "../src/sync/pushEngine";
import { computeSemanticPreview } from "../src/sync/semanticSummary";
import { StorageManager } from "../src/sync/storageManager";
import { SyncEngine } from "../src/sync/syncEngine";
import { FileSyncStateEntry } from "../src/sync/syncTypes";
import { UnifiedSyncEngine } from "../src/sync/unifiedSyncEngine";

const settings = {
  owner: "octocat",
  repo: "notes",
  branch: "main",
  excludedPaths: [".obsidian/", ".git/", "_fit/", ".trash/"],
};

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const shaOf = (text: string): Promise<string> => calculateRawGitBlobSha(bytes(text));

/** Minimal in-memory GitHub branch that applies pushed trees when the ref moves. */
class FakeGitHub {
  public readonly files = new Map<string, string>();
  public readonly mutations: string[] = [];
  private readonly blobs = new Map<string, Uint8Array>();
  private pendingTree: Array<{ path: string; sha: string | null }> = [];
  private head = "commit_0";

  public async put(path: string, text: string): Promise<string> {
    const sha = await shaOf(text);
    this.blobs.set(sha, bytes(text));
    this.files.set(path, sha);
    return sha;
  }

  public client(): GitHubClient {
    return new GitHubClient({ token: "tok", ...settings, requestFn: (params) => this.handle(params) });
  }

  private async handle(params: RequestUrlParam): Promise<RequestUrlResponse> {
    const { url } = params;
    const method = params.method || "GET";
    const reply = (json: unknown): RequestUrlResponse => ({
      status: 200,
      headers: {},
      text: "{}",
      arrayBuffer: new ArrayBuffer(0),
      json,
    });

    if (method !== "GET") {
      this.mutations.push(`${method} ${url.replace(/^.*\/git\//, "")}`);
      const payload = JSON.parse(String(params.body)) as {
        content?: string;
        tree?: Array<{ path: string; sha: string | null }>;
        sha?: string;
      };
      if (url.endsWith("/git/blobs")) {
        const content = new Uint8Array(Buffer.from(payload.content || "", "base64"));
        const sha = await calculateRawGitBlobSha(content);
        this.blobs.set(sha, content);
        return reply({ sha });
      }
      if (url.endsWith("/git/trees")) {
        this.pendingTree = payload.tree || [];
        return reply({ sha: "tree_new" });
      }
      if (url.endsWith("/git/commits")) return reply({ sha: "commit_1", tree: { sha: "tree_new" } });
      if (url.includes("/git/refs/heads/main")) {
        for (const entry of this.pendingTree) {
          if (entry.sha === null) this.files.delete(entry.path);
          else this.files.set(entry.path, entry.sha);
        }
        this.head = payload.sha || this.head;
        return reply({ ref: "refs/heads/main", object: { sha: this.head } });
      }
      throw new Error(`Unhandled mutation: ${method} ${url}`);
    }

    if (url.includes("/branches/main")) {
      return reply({ name: "main", commit: { sha: this.head, commit: { tree: { sha: `tree_${this.head}` } } } });
    }
    if (url.includes("/git/ref/heads/main")) return reply({ ref: "refs/heads/main", object: { sha: this.head } });
    if (url.includes("/git/commits/")) return reply({ sha: this.head, tree: { sha: `tree_${this.head}` } });
    if (url.includes("/git/trees/")) {
      return reply({
        sha: `tree_${this.head}`,
        truncated: false,
        tree: Array.from(this.files, ([path, sha]) => ({
          path,
          sha,
          type: "blob",
          mode: "100644",
          size: this.blobs.get(sha)?.byteLength ?? 0,
        })),
      });
    }
    if (url.includes("/git/blobs/")) {
      const content = this.blobs.get(url.split("/git/blobs/")[1].split("?")[0]);
      if (!content) throw new Error(`Unknown blob: ${url}`);
      return reply({ encoding: "base64", content: Buffer.from(content).toString("base64"), size: content.byteLength });
    }
    throw new Error(`Unhandled request: ${method} ${url}`);
  }
}

/** Makes every read of `path` fail while the file stays listed and present. */
function makeUnreadable(app: App, path: string): () => void {
  const vaultRead = app.vault.readBinary;
  const adapterRead = app.vault.adapter.readBinary;
  const denied = (): never => {
    throw new Error("EACCES: permission denied");
  };
  app.vault.readBinary = async (file: TFile) => (file.path === path ? denied() : vaultRead(file));
  app.vault.adapter.readBinary = async (target: string) => (target === path ? denied() : adapterRead(target));
  return () => {
    app.vault.readBinary = vaultRead;
    app.vault.adapter.readBinary = adapterRead;
  };
}

async function saveBaseline(app: App, files: Record<string, string>): Promise<void> {
  const entries: Record<string, FileSyncStateEntry> = {};
  for (const [path, sha] of Object.entries(files)) {
    entries[path] = { localSha: sha, remoteSha: sha, syncedAt: 1 };
  }
  await StorageManager.saveState(app, {
    version: 1,
    lastSyncedCommitSha: "commit_0",
    lastSyncedAt: 1,
    files: entries,
  });
}

describe.each([
  ["visible file", "Notes/locked.md"],
  ["hidden adapter file", ".agents/locked.md"],
])("Unreadable local files: %s", (_label, path) => {
  let app: App;
  let github: FakeGitHub;

  beforeEach(() => {
    app = new App();
    github = new FakeGitHub();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it.each([
    { name: "baseline present, remote unchanged", baseline: true, remote: "synced" },
    { name: "baseline present, remote changed", baseline: true, remote: "changed on GitHub" },
    { name: "baseline present, remote absent", baseline: true, remote: undefined },
    { name: "no baseline, remote present", baseline: false, remote: "synced" },
    { name: "no baseline, remote absent", baseline: false, remote: undefined },
  ])("UNREADABLE-001: $name is reported as unreadable, never as deleted", async ({ baseline, remote }) => {
    await app.vault.adapter.write(path, "synced");
    if (remote !== undefined) await github.put(path, remote);
    if (baseline) await saveBaseline(app, { [path]: await shaOf("synced") });
    makeUnreadable(app, path);

    const report = await new SyncEngine(app, settings, github.client()).generatePreview(true);

    const item = report.items.find((it) => it.path === path);
    expect(item?.category).toBe("LOCAL_UNREADABLE");
    expect(item?.localSha).toBeUndefined();
    expect(report.counts.LOCAL_UNREADABLE).toBe(1);

    const semantic = computeSemanticPreview(report.items);
    expect(semantic.unreadable).toBe(1);
    expect(semantic.totalPushMutations).toBe(0);
    expect(semantic.totalPullMutations).toBe(0);
    expect(semantic.totalConflicts).toBe(0);
  });

  it.each([
    { name: "remote unchanged", remote: "synced" },
    { name: "remote changed", remote: "changed on GitHub" },
    { name: "remote absent", remote: undefined },
  ])("UNREADABLE-002: Pull and Push skip the file and keep its baseline ($name)", async ({ remote }) => {
    const baseSha = await shaOf("synced");
    await app.vault.adapter.write(path, "synced");
    if (remote !== undefined) await github.put(path, remote);
    await saveBaseline(app, { [path]: baseSha });
    const restore = makeUnreadable(app, path);

    const pull = await new PullEngine(app, settings, github.client()).executeSafePull();
    const push = await new PushEngine(app, settings, github.client()).executeSafePush();

    for (const report of [pull, push]) {
      expect(report.status).toBe("PASS_WITH_WARNINGS");
      expect(report.counts.skippedUnreadable).toBe(1);
      expect(report.results).toEqual([
        expect.objectContaining({ path, action: "SKIP_UNREADABLE", status: "SKIPPED" }),
      ]);
    }
    expect(github.mutations).toEqual([]);
    expect((await StorageManager.loadState(app)).files[path]?.localSha).toBe(baseSha);
    expect(await app.vault.adapter.exists(StorageManager.getConflictsDirPath(app))).toBe(false);

    restore();
    expect(new TextDecoder().decode(await app.vault.adapter.readBinary(path))).toBe("synced");
  });

  it("UNREADABLE-003: Pull does not create a conflict copy when there is no baseline", async () => {
    await app.vault.adapter.write(path, "local text");
    await github.put(path, "remote text");
    makeUnreadable(app, path);

    const pull = await new PullEngine(app, settings, github.client()).executeSafePull();

    expect(pull.status).toBe("PASS_WITH_WARNINGS");
    expect(pull.counts.conflictsPreserved).toBe(0);
    expect(pull.counts.skippedUnreadable).toBe(1);
  });

  it("UNREADABLE-004: Unified Sync still syncs the other files and warns", async () => {
    const baseSha = await github.put(path, "synced");
    await github.put("from-github.md", "remote note");
    await app.vault.adapter.write(path, "synced");
    await app.vault.adapter.write("from-vault.md", "local note");
    await saveBaseline(app, { [path]: baseSha });
    makeUnreadable(app, path);

    const result = await new UnifiedSyncEngine(app, settings, github.client()).executeSync();

    expect(result.status).toBe("PASS_WITH_WARNINGS");
    expect(result.pulledCount).toBe(1);
    expect(result.pushedCount).toBe(1);
    expect(result.skippedCount).toBe(1);
    expect(result.summaryMessage).toContain("1 unreadable file(s) skipped");
    expect(github.files.get(path)).toBe(baseSha);
    expect(github.files.has("from-vault.md")).toBe(true);
    expect(await app.vault.adapter.exists("from-github.md")).toBe(true);
    expect((await StorageManager.loadState(app)).files[path]?.remoteSha).toBe(baseSha);
  });

  it("UNREADABLE-005: Unified Sync warns when the unreadable file is the only difference", async () => {
    const baseSha = await shaOf("synced");
    await app.vault.adapter.write(path, "synced");
    await saveBaseline(app, { [path]: baseSha });
    makeUnreadable(app, path);

    const result = await new UnifiedSyncEngine(app, settings, github.client()).executeSync();

    expect(result.status).toBe("PASS_WITH_WARNINGS");
    expect(result.skippedCount).toBe(1);
    expect(result.summaryMessage).toContain("1 unreadable file(s) skipped");
    expect((await StorageManager.loadState(app)).files[path]?.remoteSha).toBe(baseSha);
  });

  it("UNREADABLE-006: the file syncs normally once it is readable again", async () => {
    const baseSha = await github.put(path, "synced");
    await app.vault.adapter.write(path, "edited while locked");
    await saveBaseline(app, { [path]: baseSha });
    const restore = makeUnreadable(app, path);
    const engine = new UnifiedSyncEngine(app, settings, github.client());

    await engine.executeSync();
    expect(github.files.get(path)).toBe(baseSha);

    restore();
    const result = await engine.executeSync();
    expect(result.status).toBe("PASS");
    expect(github.files.get(path)).toBe(await calculateCanonicalGitBlobSha(bytes("edited while locked"), path));
  });

  it("UNREADABLE-007: a real local deletion still syncs", async () => {
    const baseSha = await github.put(path, "synced");
    await github.put("keep.md", "keep");
    await app.vault.adapter.write("keep.md", "keep");
    await saveBaseline(app, { [path]: baseSha, "keep.md": await shaOf("keep") });

    const result = await new UnifiedSyncEngine(app, settings, github.client()).executeSync();

    expect(result.status).toBe("PASS");
    expect(github.files.has(path)).toBe(false);
    expect((await StorageManager.loadState(app)).files[path]).toBeUndefined();
  });

  it("UNREADABLE-008: a file removed between listing and reading counts as deleted", async () => {
    const baseSha = await github.put(path, "synced");
    await app.vault.adapter.write(path, "synced");
    await saveBaseline(app, { [path]: baseSha });
    const removeThenFail = async (): Promise<never> => {
      await app.vault.adapter.remove(path);
      throw new Error("ENOENT: no such file");
    };
    app.vault.readBinary = removeThenFail;
    app.vault.adapter.readBinary = removeThenFail;

    const files = await new SyncEngine(app, settings, github.client()).scanLocalVault(true);

    expect(files.has(path)).toBe(false);
  });
});
