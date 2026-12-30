import { describe, it, expect, beforeEach, vi } from "vitest";
import { App, MarkdownView } from "obsidian";
import { ConflictManager, ConflictRecord } from "../src/sync/conflictManager";
import { GitHubClient } from "../src/github/githubClient";
import { StorageManager } from "../src/sync/storageManager";
import { calculateCanonicalGitBlobSha, calculateRawGitBlobSha } from "../src/sync/hashUtils";
import { SyncEngine } from "../src/sync/syncEngine";
import { UnifiedSyncEngine } from "../src/sync/unifiedSyncEngine";
import { FakeGitHub, settings as connection } from "./helpers/fakeGitHub";

describe("Conflict Resolution Engine (CONFLICT-001..008)", () => {
  let app: App;
  const settings = {
    owner: "octocat",
    repo: "notes",
    branch: "main",
    excludedPaths: [],
  };

  beforeEach(() => {
    app = new App();
  });

  it("CONFLICT-001: recordConflict stores and persists conflict record", async () => {
    const client = new GitHubClient({ token: "tok", owner: "octocat", repo: "notes", branch: "main" });
    const manager = new ConflictManager(app, settings, client);

    const record = await manager.recordConflict("Conflicted.md", "local1", "remote1", "commit1", "base1");
    expect(record.path).toBe("Conflicted.md");
    expect(record.remoteCommitSha).toBe("commit1");

    const loaded = await manager.loadConflictRecords();
    expect(loaded.length).toBe(1);
    expect(loaded[0].path).toBe("Conflicted.md");
  });

  it("CONFLICT-002: resolveKeepLocal pushes local version when remote unchanged", async () => {
    const fileContent = "# Local Authority\n";
    await app.vault.create("Note.md", fileContent);
    const localSha = await calculateRawGitBlobSha(new TextEncoder().encode(fileContent));

    let pushAttempted = false;
    const fakeRequestFn = vi.fn(async (params: { url: string; method?: string }) => {
      if (params.url.includes("/branches/main")) {
        return {
          status: 200,
          headers: {},
          text: "",
          arrayBuffer: new ArrayBuffer(0),
          json: { name: "main", commit: { sha: "commit_expected", commit: { tree: { sha: "tree_expected" } } } },
        };
      }
      if (params.url.includes("/git/trees/commit_new")) {
        return {
          status: 200,
          headers: {},
          text: "",
          arrayBuffer: new ArrayBuffer(0),
          json: { sha: "tree_new", truncated: false, tree: [{ path: "Note.md", mode: "100644", type: "blob", sha: localSha, size: fileContent.length }] },
        };
      }
      if (params.url.includes("/git/trees") && params.method === "POST") {
        return { status: 201, headers: {}, text: "", arrayBuffer: new ArrayBuffer(0), json: { sha: "tree_new" } };
      }
      if (params.url.includes("/git/trees/")) {
        return { status: 200, headers: {}, text: "", arrayBuffer: new ArrayBuffer(0), json: { sha: "tree_expected", truncated: false, tree: [{ path: "Note.md", mode: "100644", type: "blob", sha: "some_old_remote", size: 20 }] } };
      }
      if (params.url.includes("/git/blobs") && params.method === "POST") {
        return { status: 201, headers: {}, text: "", arrayBuffer: new ArrayBuffer(0), json: { sha: localSha } };
      }
      if (params.url.includes("/git/commits") && params.method === "POST") {
        return { status: 201, headers: {}, text: "", arrayBuffer: new ArrayBuffer(0), json: { sha: "commit_new" } };
      }
      if (params.url.includes("/git/refs/heads/main") && params.method === "PATCH") {
        pushAttempted = true;
        return { status: 200, headers: {}, text: "", arrayBuffer: new ArrayBuffer(0), json: { ref: "refs/heads/main", object: { sha: "commit_new" } } };
      }
      if (params.url.includes("/git/ref/heads/main")) {
        return { status: 200, headers: {}, text: "", arrayBuffer: new ArrayBuffer(0), json: { ref: "refs/heads/main", object: { sha: "commit_new" } } };
      }
      throw new Error("Unhandled: " + params.url);
    });

    const client = new GitHubClient({ token: "tok", owner: "octocat", repo: "notes", branch: "main", requestFn: fakeRequestFn });
    const manager = new ConflictManager(app, settings, client);

    const record: ConflictRecord = {
      id: "c_keep_local",
      path: "Note.md",
      localSha,
      remoteSha: "some_old_remote",
      remoteCommitSha: "commit_expected",
      detectedAt: Date.now(),
    };
    await manager.saveConflictRecords([record]);

    const result = await manager.resolveKeepLocal(record);
    expect(result.success).toBe(true);
    expect(pushAttempted).toBe(true);

    // Record is removed
    const remaining = await manager.loadConflictRecords();
    expect(remaining.length).toBe(0);
  });

  it("CONFLICT-003: resolveKeepLocal aborts when remote HEAD changed since review", async () => {
    await app.vault.create("Note.md", "# Local Text");

    const fakeRequestFn = vi.fn(async (params: { url: string }) => {
      if (params.url.includes("/branches/main")) {
        return {
          status: 200,
          headers: {},
          text: "",
          arrayBuffer: new ArrayBuffer(0),
          json: { name: "main", commit: { sha: "commit_advanced_ahead" } },
        };
      }
      throw new Error("Unhandled: " + params.url);
    });

    const client = new GitHubClient({ token: "tok", owner: "octocat", repo: "notes", branch: "main", requestFn: fakeRequestFn });
    const manager = new ConflictManager(app, settings, client);

    const record: ConflictRecord = {
      id: "c_stale_remote",
      path: "Note.md",
      localSha: "sha1",
      remoteSha: "sha2",
      remoteCommitSha: "commit_expected_old",
      detectedAt: Date.now(),
    };

    const result = await manager.resolveKeepLocal(record);
    expect(result.success).toBe(false);
    expect(result.message).toContain("Remote branch changed concurrently");
  });

  it("CONFLICT-004 & CONFLICT-005: resolveUseRemote overwrites local note when local SHA is unchanged; aborts if changed", async () => {
    const file = await app.vault.create("Note.md", "local unmodified text");
    const localBytes = await app.vault.readBinary(file);
    const localSha = await calculateCanonicalGitBlobSha(localBytes, "Note.md");

    const remoteContent = "remote authoritative text";
    const remoteSha = await calculateRawGitBlobSha(new TextEncoder().encode(remoteContent));

    const fakeRequestFn = vi.fn(async (params: { url: string }) => {
      if (params.url.includes("/branches/main")) {
        return {
          status: 200,
          headers: {},
          text: "",
          arrayBuffer: new ArrayBuffer(0),
          json: { name: "main", commit: { sha: "commit_current" } },
        };
      }
      if (params.url.includes("/git/trees/")) {
        return {
          status: 200,
          headers: {},
          text: "",
          arrayBuffer: new ArrayBuffer(0),
          json: {
            sha: "tree_current",
            truncated: false,
            tree: [{ path: "Note.md", mode: "100644", type: "blob", sha: remoteSha }],
          },
        };
      }
      if (params.url.includes("/git/blobs/" + remoteSha)) {
        return {
          status: 200,
          headers: {},
          text: "",
          arrayBuffer: new ArrayBuffer(0),
          json: {
            sha: remoteSha,
            size: remoteContent.length,
            encoding: "base64",
            content: Buffer.from(remoteContent).toString("base64"),
          },
        };
      }
      throw new Error("Unhandled: " + params.url);
    });

    const client = new GitHubClient({ token: "tok", owner: "octocat", repo: "notes", branch: "main", requestFn: fakeRequestFn });
    const manager = new ConflictManager(app, settings, client);

    const record: ConflictRecord = {
      id: "c1",
      path: "Note.md",
      localSha,
      remoteSha,
      remoteCommitSha: "commit_current",
      detectedAt: Date.now(),
    };

    // Successful Use Remote
    const res = await manager.resolveUseRemote(record);
    expect(res.success).toBe(true);

    const updatedText = await app.vault.read(file);
    expect(updatedText).toBe(remoteContent);

    // State baseline updated
    const state = await StorageManager.loadState(app);
    expect(state.files["Note.md"].remoteSha).toBe(remoteSha);

    // If local was modified concurrently: abort
    await app.vault.modify(file, "modified concurrently!");
    const abortRecord: ConflictRecord = {
      id: "c2",
      path: "Note.md",
      localSha, // old localSha
      remoteSha,
      remoteCommitSha: "commit_current",
      detectedAt: Date.now(),
    };

    const abortRes = await manager.resolveUseRemote(abortRecord);
    expect(abortRes.success).toBe(false);
    expect(abortRes.message).toContain("Aborted to prevent data loss");
  });

  it("CONFLICT-006 & CONFLICT-007: resolveKeepBoth preserves local note and creates remote conflict copy with suffix", async () => {
    const localOriginal = "my local draft";
    const file = await app.vault.create("Essay.md", localOriginal);
    const localSha = await calculateCanonicalGitBlobSha(
      await app.vault.readBinary(file),
      "Essay.md"
    );

    const remoteContent = "someone else updated essay";
    const remoteSha = await calculateRawGitBlobSha(new TextEncoder().encode(remoteContent));

    const fakeRequestFn = vi.fn(async (params: { url: string }) => {
      if (params.url.includes("/branches/main")) {
        return {
          status: 200,
          headers: {},
          text: "",
          arrayBuffer: new ArrayBuffer(0),
          json: { name: "main", commit: { sha: "commit_current" } },
        };
      }
      if (params.url.includes("/git/trees/")) {
        return {
          status: 200,
          headers: {},
          text: "",
          arrayBuffer: new ArrayBuffer(0),
          json: {
            sha: "tree_current",
            truncated: false,
            tree: [{ path: "Essay.md", mode: "100644", type: "blob", sha: remoteSha }],
          },
        };
      }
      if (params.url.includes("/git/blobs/" + remoteSha)) {
        return {
          status: 200,
          headers: {},
          text: "",
          arrayBuffer: new ArrayBuffer(0),
          json: {
            sha: remoteSha,
            size: remoteContent.length,
            encoding: "base64",
            content: Buffer.from(remoteContent).toString("base64"),
          },
        };
      }
      throw new Error("Unhandled: " + params.url);
    });

    const client = new GitHubClient({ token: "tok", owner: "octocat", repo: "notes", branch: "main", requestFn: fakeRequestFn });
    const manager = new ConflictManager(app, settings, client);

    const record: ConflictRecord = {
      id: "c_essay",
      path: "Essay.md",
      localSha,
      remoteSha,
      remoteCommitSha: "commit_current",
      detectedAt: Date.now(),
    };

    const result = await manager.resolveKeepBoth(record);
    expect(result.success).toBe(true);
    expect(result.copyPath).toBeDefined();

    // Local file was untouched
    expect(await app.vault.read(file)).toBe(localOriginal);

    // Conflict copy was created with remote content
    const copyContent = await app.vault.adapter.read(result.copyPath!);
    expect(copyContent).toBe(remoteContent);
  });

  it("CONFLICT-008: Binary conflict resolution preserves byte fidelity for images/PDFs", async () => {
    const localBytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
    const remoteBytes = new Uint8Array([137, 80, 78, 71, 99, 98, 97, 96]);
    const remoteSha = await calculateRawGitBlobSha(remoteBytes);

    const file = await app.vault.createBinary("photo.png", localBytes.buffer as ArrayBuffer);
    const localSha = await calculateCanonicalGitBlobSha(
      await app.vault.readBinary(file),
      "photo.png"
    );

    const fakeRequestFn = vi.fn(async (params: { url: string }) => {
      if (params.url.includes("/branches/main")) {
        return {
          status: 200,
          headers: {},
          text: "",
          arrayBuffer: new ArrayBuffer(0),
          json: { name: "main", commit: { sha: "commit_current" } },
        };
      }
      if (params.url.includes("/git/trees/")) {
        return {
          status: 200,
          headers: {},
          text: "",
          arrayBuffer: new ArrayBuffer(0),
          json: {
            sha: "tree_current",
            truncated: false,
            tree: [{ path: "photo.png", mode: "100644", type: "blob", sha: remoteSha }],
          },
        };
      }
      if (params.url.includes("/git/blobs/" + remoteSha)) {
        return {
          status: 200,
          headers: {},
          text: "",
          arrayBuffer: new ArrayBuffer(0),
          json: {
            sha: remoteSha,
            size: remoteBytes.length,
            encoding: "base64",
            content: Buffer.from(remoteBytes).toString("base64"),
          },
        };
      }
      throw new Error("Unhandled: " + params.url);
    });

    const client = new GitHubClient({ token: "tok", owner: "octocat", repo: "notes", branch: "main", requestFn: fakeRequestFn });
    const manager = new ConflictManager(app, settings, client);

    const record: ConflictRecord = {
      id: "c_binary",
      path: "photo.png",
      localSha,
      remoteSha,
      remoteCommitSha: "commit_current",
      detectedAt: Date.now(),
    };

    // Test Keep Both with binary
    const keepBothRes = await manager.resolveKeepBoth(record);
    expect(keepBothRes.success).toBe(true);
    const createdBinary = await app.vault.adapter.readBinary(keepBothRes.copyPath!);
    expect(new Uint8Array(createdBinary)).toEqual(remoteBytes);
    expect(new Uint8Array(await app.vault.readBinary(file))).toEqual(localBytes);
  });
});

describe("Conflict resolution keeps newer local text (CONFLICT-101..104)", () => {
  let app: App;
  let github: FakeGitHub;

  const review = async (): Promise<{ manager: ConflictManager; record: ConflictRecord }> => {
    const client = github.client();
    const manager = new ConflictManager(app, connection, client);
    const report = await new SyncEngine(app, connection, client).generatePreview(true);
    const [record] = await manager.syncWithPreviewReport(report);
    return { manager, record };
  };
  const typeWithoutSaving = (path: string, text: string): void => {
    const View = MarkdownView as unknown as new (file: { path: string }, text: string) => MarkdownView;
    (app.workspace as unknown as { leaves: unknown[] }).leaves = [{ view: new View({ path }, text) }];
  };

  beforeEach(async () => {
    app = new App();
    github = new FakeGitHub();
    await app.vault.adapter.write("a.md", "note a");
    await app.vault.adapter.write("b.md", "note b, longer");
    await new UnifiedSyncEngine(app, connection, github.client()).executeSync();
  });

  it("CONFLICT-101: Keep File does not overwrite a note created again after the review", async () => {
    await app.vault.adapter.remove("a.md");
    await github.commit("a.md", "edited on GitHub");
    const { manager, record } = await review();
    expect(record.conflictType).toBe("DELETE_LOCAL_REMOTE_MODIFIED");
    await app.vault.adapter.write("a.md", "written again here");

    expect((await manager.resolveKeepFile(record)).success).toBe(false);
    expect(await app.vault.adapter.read("a.md")).toBe("written again here");
    expect(await manager.loadConflictRecords()).toHaveLength(1);
  });

  it("CONFLICT-102: Use Remote does not overwrite a note with unsaved text in an open editor", async () => {
    await app.vault.adapter.write("a.md", "edited here");
    await github.commit("a.md", "edited on GitHub");
    const { manager, record } = await review();
    typeWithoutSaving("a.md", "edited here, still typing");

    expect((await manager.resolveUseRemote(record)).success).toBe(false);
    expect(await app.vault.adapter.read("a.md")).toBe("edited here");
    expect(await manager.loadConflictRecords()).toHaveLength(1);

    // Once the editor has saved the reviewed text, the same choice works
    typeWithoutSaving("a.md", "edited here");
    expect((await manager.resolveUseRemote(record)).success).toBe(true);
    expect(await app.vault.adapter.read("a.md")).toBe("edited on GitHub");
  });

  it("CONFLICT-103: Use Remote does not overwrite a note saved while the remote version downloads", async () => {
    await app.vault.adapter.write("a.md", "edited here");
    await github.commit("a.md", "edited on GitHub");
    const { manager, record } = await review();
    github.beforeRequest = (_method, url) => {
      if (url.includes("/git/blobs/")) void app.vault.adapter.write("a.md", "edited here, then saved");
    };

    expect((await manager.resolveUseRemote(record)).success).toBe(false);
    expect(await app.vault.adapter.read("a.md")).toBe("edited here, then saved");
  });

  it("CONFLICT-104: Delete File does not remove a note with unsaved text in an open editor", async () => {
    await app.vault.adapter.write("a.md", "edited here");
    github.files.delete("a.md");
    await github.commit("c.md", "note c");
    const { manager, record } = await review();
    expect(record.conflictType).toBe("DELETE_REMOTE_LOCAL_MODIFIED");
    typeWithoutSaving("a.md", "edited here, still typing");

    expect((await manager.resolveDeleteFile(record)).success).toBe(false);
    expect(await app.vault.adapter.read("a.md")).toBe("edited here");
  });
});
